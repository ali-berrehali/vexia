// Analytics over the 30-turn demo sample.
//
// Every number is computed from the rows — nothing here is a
// hard-coded percentage. The definitions are the ones in
// src/agent/analytics.ts, so the Go server, the web analytics page,
// the Rust CLI, and the Python harness all report the same values
// for the same data:
//
//   - Containment: the agent resolved the turn without a human
//     (resolved AND NOT escalated) / all turns.
//   - Resolution: the turn ended resolved (by the agent, or by a
//     human after a handoff) / all turns.
//   - Handoff rate: escalated turns / all turns.
//   - Grounded rate: turns whose answer was backed by citations
//     / all turns.
//   - Median first reply: the median time to the agent's first reply.
//
// For the shipped sample the expected values are containment 80%,
// resolution 90%, handoff 20%, grounded 90%, median first reply
// 1,200 ms.
package main

import "sort"

// WorkerStats is the per-worker breakdown, mirroring the TypeScript
// WorkerStats.
type WorkerStats struct {
	Worker           string  `json:"worker"`
	WorkerLabel      string  `json:"workerLabel"`
	Turns            int     `json:"turns"`
	ContainmentRate  float64 `json:"containmentRate"`
	ResolutionRate   float64 `json:"resolutionRate"`
	GroundedRate     float64 `json:"groundedRate"`
	Escalated        int     `json:"escalated"`
}

// DayStats is the per-day breakdown, mirroring the TypeScript
// DayStats.
type DayStats struct {
	Date             string  `json:"date"`
	Turns            int     `json:"turns"`
	ContainmentRate  float64 `json:"containmentRate"`
	ResolutionRate   float64 `json:"resolutionRate"`
	GroundedRate     float64 `json:"groundedRate"`
}

// ChannelStats is the per-channel breakdown (Chat vs Voice), an
// extra cut the API reports alongside the TypeScript summary.
type ChannelStats struct {
	Channel          string  `json:"channel"`
	Turns            int     `json:"turns"`
	ContainmentRate  float64 `json:"containmentRate"`
	ResolutionRate   float64 `json:"resolutionRate"`
	GroundedRate     float64 `json:"groundedRate"`
}

// AnalyticsSummary is the full summary, mirroring the TypeScript
// AnalyticsSummary.
type AnalyticsSummary struct {
	Total               int             `json:"total"`
	Escalated           int             `json:"escalated"`
	ContainmentRate     float64         `json:"containmentRate"`
	ResolutionRate      float64         `json:"resolutionRate"`
	HandoffRate         float64         `json:"handoffRate"`
	GroundedRate        float64         `json:"groundedRate"`
	MedianFirstReplyMs  float64         `json:"medianFirstReplyMs"`
	PerWorker           []WorkerStats   `json:"perWorker"`
	PerDay              []DayStats      `json:"perDay"`
	PerChannel          []ChannelStats  `json:"perChannel"`
	// Human-readable renderings of the headline numbers.
	Containment string `json:"containment"`
	Resolution  string `json:"resolution"`
	Handoff     string `json:"handoff"`
	Grounded    string `json:"grounded"`
	MedianReply string `json:"medianFirstReply"`
}

// rates is the four headline rates for a slice of turns.
type rates struct {
	containment float64
	resolution  float64
	handoff     float64
	grounded    float64
}

func rate(part, whole int) float64 {
	if whole == 0 {
		return 0
	}
	return float64(part) / float64(whole)
}

// median returns the median of a list of reply times in ms, or 0
// for an empty list.
func median(values []int) float64 {
	if len(values) == 0 {
		return 0
	}
	sorted := make([]int, len(values))
	copy(sorted, values)
	sort.Ints(sorted)
	middle := len(sorted) / 2
	if len(sorted)%2 == 1 {
		return float64(sorted[middle])
	}
	return float64(sorted[middle-1]+sorted[middle]) / 2
}

func summarize(turns []TurnRecord) rates {
	contained, resolved, escalated, grounded := 0, 0, 0, 0
	for _, t := range turns {
		if t.Resolved && !t.Escalated {
			contained++
		}
		if t.Resolved {
			resolved++
		}
		if t.Escalated {
			escalated++
		}
		if t.Grounded {
			grounded++
		}
	}
	total := len(turns)
	return rates{
		containment: rate(contained, total),
		resolution:  rate(resolved, total),
		handoff:     rate(escalated, total),
		grounded:    rate(grounded, total),
	}
}

// computeAnalytics computes the full summary for a slice of turns.
func computeAnalytics(turns []TurnRecord) AnalyticsSummary {
	summary := summarize(turns)
	replies := make([]int, len(turns))
	for i, t := range turns {
		replies[i] = t.FirstReplyMs
	}
	escalated := 0
	for _, t := range turns {
		if t.Escalated {
			escalated++
		}
	}

	var perWorker []WorkerStats
	for _, worker := range WorkerOrder {
		var workerTurns []TurnRecord
		for _, t := range turns {
			if t.Worker == worker {
				workerTurns = append(workerTurns, t)
			}
		}
		if len(workerTurns) == 0 {
			continue
		}
		ws := summarize(workerTurns)
		esc := 0
		for _, t := range workerTurns {
			if t.Escalated {
				esc++
			}
		}
		perWorker = append(perWorker, WorkerStats{
			Worker:          worker,
			WorkerLabel:     WorkerLabel(worker),
			Turns:           len(workerTurns),
			ContainmentRate: ws.containment,
			ResolutionRate:  ws.resolution,
			GroundedRate:    ws.grounded,
			Escalated:       esc,
		})
	}
	if perWorker == nil {
		perWorker = []WorkerStats{}
	}

	datesSeen := map[string]bool{}
	var dates []string
	for _, t := range turns {
		if !datesSeen[t.Date] {
			datesSeen[t.Date] = true
			dates = append(dates, t.Date)
		}
	}
	sort.Strings(dates)
	var perDay []DayStats
	for _, date := range dates {
		var dayTurns []TurnRecord
		for _, t := range turns {
			if t.Date == date {
				dayTurns = append(dayTurns, t)
			}
		}
		ds := summarize(dayTurns)
		perDay = append(perDay, DayStats{
			Date:            date,
			Turns:           len(dayTurns),
			ContainmentRate: ds.containment,
			ResolutionRate:  ds.resolution,
			GroundedRate:    ds.grounded,
		})
	}
	if perDay == nil {
		perDay = []DayStats{}
	}

	var perChannel []ChannelStats
	for _, channel := range []string{"Chat", "Voice"} {
		var channelTurns []TurnRecord
		for _, t := range turns {
			if t.Channel == channel {
				channelTurns = append(channelTurns, t)
			}
		}
		if len(channelTurns) == 0 {
			continue
		}
		cs := summarize(channelTurns)
		perChannel = append(perChannel, ChannelStats{
			Channel:         channel,
			Turns:           len(channelTurns),
			ContainmentRate: cs.containment,
			ResolutionRate:  cs.resolution,
			GroundedRate:    cs.grounded,
		})
	}
	if perChannel == nil {
		perChannel = []ChannelStats{}
	}

	medianReply := median(replies)
	return AnalyticsSummary{
		Total:              len(turns),
		Escalated:          escalated,
		ContainmentRate:    summary.containment,
		ResolutionRate:     summary.resolution,
		HandoffRate:        summary.handoff,
		GroundedRate:       summary.grounded,
		MedianFirstReplyMs: medianReply,
		PerWorker:          perWorker,
		PerDay:             perDay,
		PerChannel:         perChannel,
		Containment:        FormatRate(summary.containment),
		Resolution:         FormatRate(summary.resolution),
		Handoff:            FormatRate(summary.handoff),
		Grounded:           FormatRate(summary.grounded),
		MedianReply:        FormatReplyTime(medianReply),
	}
}

// filterTurns returns the turns matching a worker and/or day filter.
// Empty filters match everything; an unknown worker or day matches
// nothing.
func filterTurns(turns []TurnRecord, worker, day string) []TurnRecord {
	var out []TurnRecord
	for _, t := range turns {
		if worker != "" && t.Worker != worker {
			continue
		}
		if day != "" && t.Date != day {
			continue
		}
		out = append(out, t)
	}
	return out
}

// RankedArticle is one article with its score for a query. The
// scoring is the same hybrid idea the Rust CLI and the C++ library
// use: term frequency in the body, a title boost, plus recency.
// See rank.go for the formula.
type RankedArticle struct {
	Article
	Score         float64  `json:"score"`
	TextScore     float64  `json:"textScore"`
	RecencyScore  float64  `json:"recencyScore"`
	MatchedTerms  []string `json:"matchedTerms"`
}
