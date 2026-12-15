package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

type shopifyConfig struct {
	Shop         string
	AccessToken  string
	APIVersion   string
	BaseURL      string
	Client       *http.Client
	ClientID     string
	ClientSecret string
	RefreshToken string
}

func loadShopifyConfig() shopifyConfig {
	cfg := shopifyConfig{
		Shop:         strings.TrimSpace(os.Getenv("VEXIA_SHOPIFY_SHOP")),
		AccessToken:  strings.TrimSpace(os.Getenv("VEXIA_SHOPIFY_ACCESS_TOKEN")),
		APIVersion:   strings.TrimSpace(os.Getenv("VEXIA_SHOPIFY_API_VERSION")),
		ClientID:     strings.TrimSpace(os.Getenv("VEXIA_SHOPIFY_CLIENT_ID")),
		ClientSecret: strings.TrimSpace(os.Getenv("VEXIA_SHOPIFY_CLIENT_SECRET")),
		RefreshToken: strings.TrimSpace(os.Getenv("VEXIA_SHOPIFY_REFRESH_TOKEN")),
	}
	if cfg.APIVersion == "" {
		cfg.APIVersion = "2026-10"
	}
	return cfg
}

// refreshShopifyAccessToken exchanges a refresh token for a fresh
// expiring access token. Shopify apps created after 1 Dec 2026 only get
// expiring offline tokens (1 hour), so a stored access token alone goes
// stale; the refresh token (90 days) renews it at every startup.
func refreshShopifyAccessToken(ctx context.Context, cfg shopifyConfig) (string, error) {
	baseURL := cfg.BaseURL
	if baseURL == "" {
		baseURL = "https://" + cfg.Shop
	}
	url := strings.TrimRight(baseURL, "/") + "/admin/oauth/access_token"
	body, _ := json.Marshal(map[string]string{
		"grant_type":    "refresh_token",
		"client_id":     cfg.ClientID,
		"client_secret": cfg.ClientSecret,
		"refresh_token": cfg.RefreshToken,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	client := cfg.Client
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("Shopify token refresh returned status %d", resp.StatusCode)
	}
	var decoded struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.Unmarshal(data, &decoded); err != nil {
		return "", err
	}
	if decoded.AccessToken == "" {
		return "", errors.New("Shopify token refresh returned no access token")
	}
	return decoded.AccessToken, nil
}

// shopifyRefreshInterval reads VEXIA_SHOPIFY_REFRESH_MINUTES. Zero (the
// default) keeps the startup snapshot only.
func shopifyRefreshInterval(cfg shopifyConfig) time.Duration {
	if cfg.Shop == "" {
		return 0
	}
	minutes := envInt("VEXIA_SHOPIFY_REFRESH_MINUTES", 0)
	if minutes <= 0 {
		return 0
	}
	if minutes < 5 {
		minutes = 5
	}
	return time.Duration(minutes) * time.Minute
}

// refreshShopifyLoop reloads orders, customers, and policies on a
// timer and swaps them into the live store. A failed refresh keeps
// the last good data and logs the error, so a Shopify outage never
// takes the agent down. With a refresh token, each pass exchanges the
// configured refresh token again; the replacement Shopify returns is
// deliberately not used, because using it would retire the token in
// the server environment and the next restart would fail.
func refreshShopifyLoop(ctx context.Context, cfg shopifyConfig, base *store, live *liveStore, every time.Duration) {
	ticker := time.NewTicker(every)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		next := *base
		loadCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		err := loadShopifyWorkspace(loadCtx, cfg, &next)
		cancel()
		if err != nil {
			log.Printf("vexia-server: Shopify refresh failed, keeping previous data: %v", err)
			continue
		}
		live.set(&next)
		log.Printf("vexia-server: Shopify data refreshed (%d orders, %d customers, %d policies)",
			len(next.Orders), len(next.Customers), len(next.Articles))
	}
}

func loadShopifyWorkspace(ctx context.Context, cfg shopifyConfig, s *store) error {
	if cfg.Shop == "" && cfg.AccessToken == "" && cfg.RefreshToken == "" {
		return nil
	}
	if cfg.Shop == "" {
		return errors.New("Shopify shop must be set")
	}
	if cfg.RefreshToken != "" {
		if cfg.ClientID == "" || cfg.ClientSecret == "" {
			return errors.New("Shopify refresh token needs client ID and client secret")
		}
		// Refresh on its own clock: the caller's load timeout also has
		// to cover the workspace GraphQL fetch after this.
		refreshCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		token, err := refreshShopifyAccessToken(refreshCtx, cfg)
		cancel()
		if err != nil {
			return err
		}
		cfg.AccessToken = token
	}
	if cfg.AccessToken == "" {
		return errors.New("Shopify shop and access token must be set together")
	}
	if cfg.BaseURL == "" && !strings.HasSuffix(cfg.Shop, ".myshopify.com") {
		return errors.New("Shopify shop must be a myshopify.com domain")
	}
	workspace, err := fetchShopifyWorkspace(ctx, cfg)
	if err != nil {
		return err
	}
	if len(workspace.Articles) == 0 {
		workspace.Articles = s.Articles
	}
	if err := validateWorkspaceData(workspace); err != nil {
		return err
	}
	s.Orders = workspace.Orders
	s.Customers = workspace.Customers
	s.Articles = workspace.Articles
	return nil
}

func fetchShopifyWorkspace(ctx context.Context, cfg shopifyConfig) (workspaceData, error) {
	baseURL := cfg.BaseURL
	if baseURL == "" {
		baseURL = "https://" + cfg.Shop
	}
	url := strings.TrimRight(baseURL, "/") + "/admin/api/" + cfg.APIVersion + "/graphql.json"
	query := `query VexiaWorkspace {
  orders(first: 50, reverse: true) { nodes {
    id name displayFulfillmentStatus displayFinancialStatus
    totalPriceSet { shopMoney { amount } }
    customer { id displayName defaultEmailAddress { emailAddress } }
    lineItems(first: 5) { nodes { title quantity } }
    fulfillments(first: 1) { trackingInfo { number } }
  } }
  customers(first: 50) { nodes { id displayName defaultEmailAddress { emailAddress } } }
  shop { shopPolicies { id title type body url } }
}`
	body, _ := json.Marshal(map[string]string{"query": query})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return workspaceData{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Shopify-Access-Token", cfg.AccessToken)
	client := cfg.Client
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return workspaceData{}, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return workspaceData{}, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return workspaceData{}, fmt.Errorf("Shopify returned status %d", resp.StatusCode)
	}
	var decoded struct {
		Data struct {
			Orders struct {
				Nodes []struct {
					ID                       string `json:"id"`
					Name                     string `json:"name"`
					DisplayFulfillmentStatus string `json:"displayFulfillmentStatus"`
					DisplayFinancialStatus   string `json:"displayFinancialStatus"`
					TotalPriceSet            struct {
						ShopMoney struct {
							Amount string `json:"amount"`
						} `json:"shopMoney"`
					} `json:"totalPriceSet"`
					Customer *struct {
						ID                  string `json:"id"`
						DisplayName         string `json:"displayName"`
						DefaultEmailAddress *struct {
							EmailAddress string `json:"emailAddress"`
						} `json:"defaultEmailAddress"`
					} `json:"customer"`
					LineItems struct {
						Nodes []struct {
							Title    string `json:"title"`
							Quantity int    `json:"quantity"`
						} `json:"nodes"`
					} `json:"lineItems"`
					Fulfillments []struct {
						TrackingInfo []struct {
							Number string `json:"number"`
						} `json:"trackingInfo"`
					} `json:"fulfillments"`
				} `json:"nodes"`
			} `json:"orders"`
			Customers struct {
				Nodes []struct {
					ID                  string `json:"id"`
					DisplayName         string `json:"displayName"`
					DefaultEmailAddress *struct {
						EmailAddress string `json:"emailAddress"`
					} `json:"defaultEmailAddress"`
				} `json:"nodes"`
			} `json:"customers"`
			Shop struct {
				ShopPolicies []shopifyPolicy `json:"shopPolicies"`
			} `json:"shop"`
		} `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(data, &decoded); err != nil {
		return workspaceData{}, err
	}
	if len(decoded.Errors) > 0 {
		return workspaceData{}, fmt.Errorf("Shopify GraphQL error: %s", decoded.Errors[0].Message)
	}

	customersByID := map[string]Customer{}
	for _, customer := range decoded.Data.Customers.Nodes {
		customersByID[customer.ID] = Customer{ID: customer.ID, Name: customer.DisplayName, Email: shopifyEmail(customer.DefaultEmailAddress), Plan: "Shopify"}
	}
	workspace := workspaceData{}
	for _, order := range decoded.Data.Orders.Nodes {
		customerID := ""
		if order.Customer != nil && order.Customer.ID != "" {
			customerID = order.Customer.ID
			if _, ok := customersByID[customerID]; !ok {
				customersByID[customerID] = Customer{
					ID: customerID, Name: order.Customer.DisplayName,
					Email: shopifyEmail(order.Customer.DefaultEmailAddress), Plan: "Shopify",
				}
			}
		} else {
			// Guest checkout: the order has no customer record. Keep the
			// order visible under a placeholder customer instead of
			// dropping it, which would leave the workspace empty.
			customerID = "guest-" + order.Name
			if _, ok := customersByID[customerID]; !ok {
				customersByID[customerID] = Customer{ID: customerID, Name: "Guest", Plan: "Shopify"}
			}
		}
		amount, err := strconv.ParseFloat(order.TotalPriceSet.ShopMoney.Amount, 64)
		if err != nil {
			return workspaceData{}, fmt.Errorf("invalid Shopify amount for %s", order.Name)
		}
		items := []string{}
		for _, item := range order.LineItems.Nodes {
			items = append(items, fmt.Sprintf("%s x%d", item.Title, item.Quantity))
		}
		tracking := ""
		if len(order.Fulfillments) > 0 && len(order.Fulfillments[0].TrackingInfo) > 0 {
			tracking = order.Fulfillments[0].TrackingInfo[0].Number
		}
		workspace.Orders = append(workspace.Orders, Order{
			ID: order.Name, CustomerID: customerID,
			Item: strings.Join(items, ", "), AmountCents: int(math.Round(amount * 100)),
			Status:   shopifyOrderStatus(order.DisplayFinancialStatus, order.DisplayFulfillmentStatus),
			Tracking: tracking,
		})
	}
	for _, customer := range customersByID {
		workspace.Customers = append(workspace.Customers, customer)
	}
	for _, policy := range decoded.Data.Shop.ShopPolicies {
		if strings.TrimSpace(policy.Body) == "" {
			continue
		}
		id := policy.ID
		if id == "" {
			id = "SHOPIFY-" + policy.Type
		}
		workspace.Articles = append(workspace.Articles, Article{
			ID: id, Title: policy.Title,
			Body: policy.Body, UpdatedAt: time.Now().UTC().Format("2006-01-02"),
		})
	}
	return workspace, nil
}

type shopifyPolicy struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Type  string `json:"type"`
	Body  string `json:"body"`
	URL   string `json:"url"`
}

func shopifyOrderStatus(financial, fulfillment string) string {
	if strings.EqualFold(financial, "REFUNDED") {
		return "refunded"
	}
	switch strings.ToUpper(fulfillment) {
	case "FULFILLED", "PARTIALLY_FULFILLED":
		return "shipped"
	default:
		return "processing"
	}
}

func shopifyEmail(address *struct {
	EmailAddress string `json:"emailAddress"`
}) string {
	if address == nil {
		return ""
	}
	return address.EmailAddress
}
