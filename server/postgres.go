package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

type turnRecordStore interface {
	append(workspaceID, prompt string, turn AgentTurn) error
	actions(workspaceID, status string) ([]PendingAction, error)
	decide(workspaceID, id, status string) (PendingAction, bool, error)
}

type postgresTurnStore struct {
	db          *sql.DB
	workspaceID string
}

const postgresSchema = `
CREATE TABLE IF NOT EXISTS vexia_turn_records (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  turn JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vexia_turn_records_workspace_created_idx
  ON vexia_turn_records (workspace_id, created_at);
CREATE INDEX IF NOT EXISTS vexia_turn_records_pending_action_idx
  ON vexia_turn_records ((turn -> 'pendingAction' ->> 'id'))
  WHERE turn ? 'pendingAction';
`

func openPostgresTurnStore(databaseURL string) (*postgresTurnStore, error) {
	if strings.TrimSpace(databaseURL) == "" {
		return nil, nil
	}
	db, err := sql.Open("pgx", databaseURL)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(30 * time.Minute)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		db.Close()
		return nil, err
	}
	if _, err := db.ExecContext(ctx, postgresSchema); err != nil {
		db.Close()
		return nil, err
	}
	workspaceID := strings.TrimSpace(os.Getenv("VEXIA_WORKSPACE_ID"))
	if workspaceID == "" {
		workspaceID = "default"
	}
	return &postgresTurnStore{db: db, workspaceID: workspaceID}, nil
}

func (s *postgresTurnStore) append(workspaceID, prompt string, turn AgentTurn) error {
	data, err := json.Marshal(turn)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO vexia_turn_records (id, workspace_id, prompt, turn)
		VALUES ($1, $2, $3, $4::jsonb)`,
		"turn-"+randomHex(8), workspaceOrDefault(workspaceID, s.workspaceID), prompt, string(data))
	return err
}

func (s *postgresTurnStore) actions(workspaceID, status string) ([]PendingAction, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, `
		SELECT turn -> 'pendingAction'
		FROM vexia_turn_records
		WHERE workspace_id = $1
		  AND turn ? 'pendingAction'
		  AND ($2 = '' OR turn -> 'pendingAction' ->> 'status' = $2)
		ORDER BY created_at`, workspaceOrDefault(workspaceID, s.workspaceID), status)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PendingAction{}
	for rows.Next() {
		var data []byte
		if err := rows.Scan(&data); err != nil {
			return nil, err
		}
		var action PendingAction
		if err := json.Unmarshal(data, &action); err != nil {
			return nil, err
		}
		out = append(out, action)
	}
	return out, rows.Err()
}

func (s *postgresTurnStore) decide(workspaceID, id, status string) (PendingAction, bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var data []byte
	err := s.db.QueryRowContext(ctx, `
		UPDATE vexia_turn_records
		SET turn = jsonb_set(turn, '{pendingAction,status}', to_jsonb($3::text))
		WHERE workspace_id = $1
		  AND turn -> 'pendingAction' ->> 'id' = $2
		  AND turn -> 'pendingAction' ->> 'status' = 'pending'
		RETURNING turn -> 'pendingAction'`, workspaceOrDefault(workspaceID, s.workspaceID), id, status).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		// Distinguish an unknown action from one already decided.
		err = s.db.QueryRowContext(ctx, `
			SELECT turn -> 'pendingAction'
			FROM vexia_turn_records
			WHERE workspace_id = $1
			  AND turn -> 'pendingAction' ->> 'id' = $2`, workspaceOrDefault(workspaceID, s.workspaceID), id).Scan(&data)
		if errors.Is(err, sql.ErrNoRows) {
			return PendingAction{}, false, nil
		}
		if err != nil {
			return PendingAction{}, true, err
		}
		var action PendingAction
		if err := json.Unmarshal(data, &action); err != nil {
			return PendingAction{}, true, err
		}
		return action, true, errors.New("action already decided")
	}
	if err != nil {
		return PendingAction{}, true, err
	}
	var action PendingAction
	if err := json.Unmarshal(data, &action); err != nil {
		return PendingAction{}, true, err
	}
	return action, true, nil
}

func workspaceOrDefault(workspaceID, fallback string) string {
	if workspaceID != "" {
		return workspaceID
	}
	return fallback
}
