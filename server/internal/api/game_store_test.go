package api

import (
	"context"
	"sort"

	"harbor/server/internal/db"

	"github.com/jackc/pgx/v5"
)

func (m *memRepo) GameSeats(context.Context) ([]db.GameSeatsRow, error) {
	var seats []db.GameSeatsRow
	for _, u := range m.users {
		if u.IsActive {
			seats = append(seats, db.GameSeatsRow{ID: u.ID, Role: u.Role})
		}
	}
	sort.Slice(seats, func(i, j int) bool { return seats[i].Role < seats[j].Role })
	return seats, nil
}

func (m *memRepo) StartGame(_ context.Context, p db.StartGameParams) error {
	key := db.LockGameParams(p)
	if _, ok := m.games[key]; !ok {
		m.games[key] = db.GameState{OwnerID: p.OwnerID, PartnerID: p.PartnerID, RoundNo: 1}
	}
	return nil
}

func (m *memRepo) LockGame(_ context.Context, p db.LockGameParams) (db.GameState, error) {
	g, ok := m.games[p]
	if !ok {
		return g, pgx.ErrNoRows
	}
	return g, nil
}

func (m *memRepo) UpdateGame(_ context.Context, p db.UpdateGameParams) error {
	m.games[db.LockGameParams{OwnerID: p.OwnerID, PartnerID: p.PartnerID}] = db.GameState(p)
	return nil
}

func (m *memRepo) SavePostcard(_ context.Context, p db.SavePostcardParams) error {
	m.cards = append(m.cards, p)
	return nil
}

func (m *memRepo) Album(_ context.Context, p db.AlbumParams) ([]db.AlbumRow, error) {
	var rows []db.AlbumRow
	for _, c := range m.cards {
		if c.OwnerID == p.OwnerID && c.PartnerID == p.PartnerID {
			rows = append(rows, db.AlbumRow{FirstLight: min(c.OwnerLight, c.PartnerLight), SecondLight: max(c.OwnerLight, c.PartnerLight), Copies: 1, Best: c.Stars, CollectedAt: c.CollectedAt})
		}
	}
	return rows, nil
}
