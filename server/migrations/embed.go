package migrations

import "embed"

// FS holds embedded PostgreSQL migration SQL files.
//
//go:embed *.sql
var FS embed.FS
