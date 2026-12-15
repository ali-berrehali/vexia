package main

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"os"
	"strings"
)

type workspaceCredentials struct {
	TurnToken     string `json:"turnToken"`
	ApproverToken string `json:"approverToken"`
}

func loadWorkspaceCredentials() (map[string]workspaceCredentials, error) {
	raw := strings.TrimSpace(os.Getenv("VEXIA_WORKSPACES_JSON"))
	if raw == "" {
		return nil, nil
	}
	var workspaces map[string]workspaceCredentials
	if err := json.Unmarshal([]byte(raw), &workspaces); err != nil {
		return nil, err
	}
	if len(workspaces) == 0 {
		return nil, errors.New("VEXIA_WORKSPACES_JSON must define at least one workspace")
	}
	seen := map[string]bool{}
	for id, credentials := range workspaces {
		if strings.TrimSpace(id) == "" || credentials.TurnToken == "" || credentials.ApproverToken == "" {
			return nil, errors.New("each workspace needs turnToken and approverToken")
		}
		for _, token := range []string{credentials.TurnToken, credentials.ApproverToken} {
			if seen[token] {
				return nil, errors.New("workspace tokens must be unique")
			}
			seen[token] = true
		}
	}
	return workspaces, nil
}

func (c turnConfig) workspaceForTurnToken(token string) (string, bool) {
	if len(c.Workspaces) > 0 {
		for id, credentials := range c.Workspaces {
			if subtle.ConstantTimeCompare([]byte(token), []byte(credentials.TurnToken)) == 1 {
				return id, true
			}
		}
		return "", false
	}
	if c.Token != "" && subtle.ConstantTimeCompare([]byte(token), []byte(c.Token)) == 1 {
		return c.singleWorkspaceID(), true
	}
	return "", false
}

func (c turnConfig) workspaceForApproverToken(token string) (string, bool) {
	if len(c.Workspaces) > 0 {
		for id, credentials := range c.Workspaces {
			if subtle.ConstantTimeCompare([]byte(token), []byte(credentials.ApproverToken)) == 1 {
				return id, true
			}
		}
		return "", false
	}
	// No fallback to the turn token: the turn token ships inside the
	// public browser bundle, so anyone who opened the app could read it.
	// Without its own approver token the approval API stays closed.
	approverToken := c.ApproverToken
	if approverToken == "" || approverToken == c.Token {
		return "", false
	}
	if subtle.ConstantTimeCompare([]byte(token), []byte(approverToken)) == 1 {
		return c.singleWorkspaceID(), true
	}
	return "", false
}

func validateWorkspaceConfig(cfg turnConfig) error {
	if cfg.Token != "" && cfg.ApproverToken == cfg.Token {
		return errors.New("VEXIA_APPROVER_TOKEN must differ from VEXIA_TURN_TOKEN (the turn token is visible in the browser bundle)")
	}
	if len(cfg.Workspaces) == 0 {
		return nil
	}
	for id := range cfg.Workspaces {
		if _, ok := cfg.WorkspaceData[id]; !ok {
			return errors.New("workspace " + id + " has credentials but no business data")
		}
	}
	for id := range cfg.WorkspaceData {
		if _, ok := cfg.Workspaces[id]; !ok {
			return errors.New("workspace " + id + " has business data but no credentials")
		}
	}
	return nil
}

func (c turnConfig) singleWorkspaceID() string {
	if c.WorkspaceID != "" {
		return c.WorkspaceID
	}
	return "default"
}
