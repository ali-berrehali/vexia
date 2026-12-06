package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
)

// workspaceData is the operator-supplied replacement for the demo
// orders, customers, and knowledge articles. A store integration can
// export this JSON shape; Vexia validates it before serving answers
// from it.
type workspaceData struct {
	Orders    []Order    `json:"orders"`
	Customers []Customer `json:"customers"`
	Articles  []Article  `json:"articles"`
}

func loadWorkspaceData(path string, s *store) error {
	if strings.TrimSpace(path) == "" {
		return nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var workspace workspaceData
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&workspace); err != nil {
		return fmt.Errorf("workspace data: %w", err)
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		return errors.New("workspace data has trailing content")
	}
	if err := validateWorkspaceData(workspace); err != nil {
		return err
	}
	s.Orders = workspace.Orders
	s.Customers = workspace.Customers
	s.Articles = workspace.Articles
	return nil
}

func validateWorkspaceData(workspace workspaceData) error {
	if len(workspace.Customers) == 0 || len(workspace.Orders) == 0 || len(workspace.Articles) == 0 {
		return errors.New("workspace data must contain customers, orders, and articles")
	}
	customers := map[string]bool{}
	for _, customer := range workspace.Customers {
		if strings.TrimSpace(customer.ID) == "" || strings.TrimSpace(customer.Name) == "" || customers[customer.ID] {
			return fmt.Errorf("invalid or duplicate customer %q", customer.ID)
		}
		customers[customer.ID] = true
	}
	orders := map[string]bool{}
	for _, order := range workspace.Orders {
		if strings.TrimSpace(order.ID) == "" || orders[order.ID] || !customers[order.CustomerID] ||
			strings.TrimSpace(order.Item) == "" || order.AmountCents < 0 ||
			!oneOf(order.Status, "shipped", "processing", "delivered", "refunded") {
			return fmt.Errorf("invalid or duplicate order %q", order.ID)
		}
		orders[order.ID] = true
	}
	articles := map[string]bool{}
	for _, article := range workspace.Articles {
		if strings.TrimSpace(article.ID) == "" || articles[article.ID] ||
			strings.TrimSpace(article.Title) == "" || strings.TrimSpace(article.Body) == "" {
			return fmt.Errorf("invalid or duplicate article %q", article.ID)
		}
		articles[article.ID] = true
	}
	return nil
}

func loadWorkspaceDataByWorkspace(path string) (map[string]workspaceData, error) {
	if strings.TrimSpace(path) == "" {
		return nil, nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var byWorkspace map[string]workspaceData
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&byWorkspace); err != nil {
		return nil, fmt.Errorf("workspace data by workspace: %w", err)
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		return nil, errors.New("workspace data by workspace has trailing content")
	}
	if len(byWorkspace) == 0 {
		return nil, errors.New("workspace data by workspace must not be empty")
	}
	for id, workspace := range byWorkspace {
		if strings.TrimSpace(id) == "" {
			return nil, errors.New("workspace data ID must not be empty")
		}
		if err := validateWorkspaceData(workspace); err != nil {
			return nil, fmt.Errorf("workspace %q: %w", id, err)
		}
	}
	return byWorkspace, nil
}

func (s *store) forWorkspace(data workspaceData) *store {
	clone := *s
	clone.Orders = data.Orders
	clone.Customers = data.Customers
	clone.Articles = data.Articles
	return &clone
}
