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
		m.games[key] = db.GameState{OwnerID: p.OwnerID, PartnerID: p.PartnerID, Chapter: defaultChapter, RoundNo: 1}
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

func (m *memRepo) AlbumByChapter(_ context.Context, p db.AlbumByChapterParams) ([]db.AlbumByChapterRow, error) {
	type groupKey struct{ first, second string }
	groups := make(map[groupKey]*db.AlbumByChapterRow)
	for _, c := range m.cards {
		if c.OwnerID != p.OwnerID || c.PartnerID != p.PartnerID || c.Chapter != p.Chapter {
			continue
		}
		k := groupKey{first: min(c.OwnerLight, c.PartnerLight), second: max(c.OwnerLight, c.PartnerLight)}
		if existing, ok := groups[k]; ok {
			existing.Copies++
			if c.Stars > existing.Best {
				existing.Best = c.Stars
			}
			if c.CollectedAt.Time.After(existing.CollectedAt.Time) {
				existing.CollectedAt = c.CollectedAt
			}
			continue
		}
		groups[k] = &db.AlbumByChapterRow{
			FirstLight:  k.first,
			SecondLight: k.second,
			Copies:      1,
			Best:        c.Stars,
			CollectedAt: c.CollectedAt,
		}
	}
	rows := make([]db.AlbumByChapterRow, 0, len(groups))
	for _, r := range groups {
		rows = append(rows, *r)
	}
	sort.Slice(rows, func(i, j int) bool {
		return rows[i].CollectedAt.Time.After(rows[j].CollectedAt.Time)
	})
	return rows, nil
}

func (m *memRepo) AlbumAll(_ context.Context, p db.AlbumAllParams) ([]db.AlbumAllRow, error) {
	type groupKey struct{ chapter, first, second string }
	groups := make(map[groupKey]*db.AlbumAllRow)
	for _, c := range m.cards {
		if c.OwnerID != p.OwnerID || c.PartnerID != p.PartnerID {
			continue
		}
		k := groupKey{chapter: c.Chapter, first: min(c.OwnerLight, c.PartnerLight), second: max(c.OwnerLight, c.PartnerLight)}
		if existing, ok := groups[k]; ok {
			existing.Copies++
			if c.Stars > existing.Best {
				existing.Best = c.Stars
			}
			if c.CollectedAt.Time.After(existing.CollectedAt.Time) {
				existing.CollectedAt = c.CollectedAt
			}
			continue
		}
		groups[k] = &db.AlbumAllRow{
			Chapter:     k.chapter,
			FirstLight:  k.first,
			SecondLight: k.second,
			Copies:      1,
			Best:        c.Stars,
			CollectedAt: c.CollectedAt,
		}
	}
	rows := make([]db.AlbumAllRow, 0, len(groups))
	for _, r := range groups {
		rows = append(rows, *r)
	}
	sort.Slice(rows, func(i, j int) bool {
		return rows[i].CollectedAt.Time.After(rows[j].CollectedAt.Time)
	})
	return rows, nil
}

func (m *memRepo) ListKeepsakes(_ context.Context, p db.ListKeepsakesParams) ([]db.GameKeepsake, error) {
	var out []db.GameKeepsake
	for _, k := range m.keepsakes {
		if k.OwnerID == p.OwnerID && k.PartnerID == p.PartnerID {
			out = append(out, k)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].FoundAt.Time.Equal(out[j].FoundAt.Time) {
			return out[i].FoundAt.Time.Before(out[j].FoundAt.Time)
		}
		if out[i].Chapter != out[j].Chapter {
			return out[i].Chapter < out[j].Chapter
		}
		return out[i].KeepsakeID < out[j].KeepsakeID
	})
	return out, nil
}

func (m *memRepo) InsertKeepsake(_ context.Context, p db.InsertKeepsakeParams) (int64, error) {
	for _, k := range m.keepsakes {
		if k.OwnerID == p.OwnerID && k.PartnerID == p.PartnerID && k.Chapter == p.Chapter && k.KeepsakeID == p.KeepsakeID {
			return 0, nil
		}
	}
	m.keepsakes = append(m.keepsakes, db.GameKeepsake(p))
	return 1, nil
}

func (m *memRepo) ListEchoes(_ context.Context, p db.ListEchoesParams) ([]db.GameEcho, error) {
	var out []db.GameEcho
	for _, e := range m.echoes {
		if e.OwnerID == p.OwnerID && e.PartnerID == p.PartnerID {
			out = append(out, e)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].SentAt.Time.Equal(out[j].SentAt.Time) {
			return out[i].SentAt.Time.Before(out[j].SentAt.Time)
		}
		return out[i].EchoID < out[j].EchoID
	})
	return out, nil
}

func (m *memRepo) InsertEcho(_ context.Context, p db.InsertEchoParams) (int64, error) {
	for _, e := range m.echoes {
		if e.OwnerID == p.OwnerID && e.PartnerID == p.PartnerID && e.EchoID == p.EchoID {
			return 0, nil
		}
	}
	m.echoes = append(m.echoes, db.GameEcho{
		OwnerID:     p.OwnerID,
		PartnerID:   p.PartnerID,
		EchoID:      p.EchoID,
		FromChapter: p.FromChapter,
		ToChapter:   p.ToChapter,
		SentByRole:  p.SentByRole,
		SentAt:      p.SentAt,
	})
	return 1, nil
}

func (m *memRepo) AcknowledgeEcho(_ context.Context, p db.AcknowledgeEchoParams) (int64, error) {
	for i := range m.echoes {
		e := &m.echoes[i]
		if e.OwnerID == p.OwnerID && e.PartnerID == p.PartnerID && e.EchoID == p.EchoID && !e.AcknowledgedAt.Valid {
			e.AcknowledgedAt = p.AcknowledgedAt
			return 1, nil
		}
	}
	return 0, nil
}
