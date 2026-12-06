package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// turnRecord is the durable audit record for one real-model turn.
// When VEXIA_DATA_FILE is set, records survive server restarts in a
// local JSON file. This is the single-operator persistence layer;
// a hosted multi-tenant deployment should replace it with Postgres.
type turnRecord struct {
	ID          string    `json:"id"`
	WorkspaceID string    `json:"workspaceId"`
	Prompt      string    `json:"prompt"`
	Turn        AgentTurn `json:"turn"`
	CreatedAt   string    `json:"createdAt"`
}

type persistentTurnStore struct {
	mu      sync.Mutex
	path    string
	records []turnRecord
}

func openPersistentTurnStore(path string) (*persistentTurnStore, error) {
	if strings.TrimSpace(path) == "" {
		return nil, nil
	}
	s := &persistentTurnStore{path: path}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	if len(data) == 0 {
		return s, nil
	}
	if err := json.Unmarshal(data, &s.records); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *persistentTurnStore) append(workspaceID, prompt string, turn AgentTurn) error {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if workspaceID == "" {
		workspaceID = "default"
	}
	record := turnRecord{
		ID:          "turn-" + randomHex(8),
		WorkspaceID: workspaceID,
		Prompt:      prompt,
		Turn:        turn,
		CreatedAt:   time.Now().UTC().Format(time.RFC3339),
	}
	s.records = append(s.records, record)
	if err := s.saveLocked(); err != nil {
		s.records = s.records[:len(s.records)-1]
		return err
	}
	return nil
}

func (s *persistentTurnStore) actions(workspaceID, status string) ([]PendingAction, error) {
	if s == nil {
		return []PendingAction{}, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []PendingAction{}
	for _, record := range s.records {
		if record.WorkspaceID != workspaceID && !(record.WorkspaceID == "" && workspaceID == "default") {
			continue
		}
		action := record.Turn.PendingAction
		if action == nil {
			continue
		}
		if status == "" || action.Status == status {
			out = append(out, *action)
		}
	}
	return out, nil
}

func (s *persistentTurnStore) decide(workspaceID, id, status string) (PendingAction, bool, error) {
	if s == nil {
		return PendingAction{}, false, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.records {
		if s.records[i].WorkspaceID != workspaceID && !(s.records[i].WorkspaceID == "" && workspaceID == "default") {
			continue
		}
		action := s.records[i].Turn.PendingAction
		if action == nil || action.ID != id {
			continue
		}
		if action.Status != "pending" {
			return *action, true, errors.New("action already decided")
		}
		action.Status = status
		if err := s.saveLocked(); err != nil {
			action.Status = "pending"
			return PendingAction{}, true, err
		}
		return *action, true, nil
	}
	return PendingAction{}, false, nil
}

func (s *persistentTurnStore) saveLocked() error {
	data, err := json.MarshalIndent(s.records, "", "  ")
	if err != nil {
		return err
	}
	dir := filepath.Dir(s.path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".vexia-turns-*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if err := tmp.Chmod(0o600); err != nil {
		tmp.Close()
		return err
	}
	if _, err := tmp.Write(append(data, '\n')); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, s.path)
}

type actionHandler struct {
	cfg   turnConfig
	store turnRecordStore
}

func (h *actionHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if h.store == nil {
		errorResponse(w, http.StatusServiceUnavailable, "persistent action store is not configured")
		return
	}
	token := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	workspaceID, ok := h.cfg.workspaceForApproverToken(token)
	if !ok {
		errorResponse(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if r.URL.Path == "/api/actions" {
		if r.Method != http.MethodGet {
			errorResponse(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		status := r.URL.Query().Get("status")
		if status != "" && !oneOf(status, "pending", "approved", "rejected") {
			errorResponse(w, http.StatusBadRequest, "unknown action status")
			return
		}
		actions, err := h.store.actions(workspaceID, status)
		if err != nil {
			errorResponse(w, http.StatusInternalServerError, "could not load actions")
			return
		}
		writeJSON(w, http.StatusOK, actions)
		return
	}
	rest := strings.TrimPrefix(r.URL.Path, "/api/actions/")
	parts := strings.Split(rest, "/")
	if len(parts) != 2 || parts[0] == "" || !oneOf(parts[1], "approve", "reject") {
		errorResponse(w, http.StatusNotFound, "unknown action route")
		return
	}
	if r.Method != http.MethodPost {
		errorResponse(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	status := "approved"
	if parts[1] == "reject" {
		status = "rejected"
	}
	action, found, err := h.store.decide(workspaceID, parts[0], status)
	if !found {
		errorResponse(w, http.StatusNotFound, "unknown action")
		return
	}
	if err != nil {
		if err.Error() == "action already decided" {
			errorResponse(w, http.StatusConflict, err.Error())
			return
		}
		errorResponse(w, http.StatusInternalServerError, "could not save action decision")
		return
	}
	writeJSON(w, http.StatusOK, action)
}
