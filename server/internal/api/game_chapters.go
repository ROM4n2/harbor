package api

type landmark struct{ spot, clue string }

type keepsakeSpec struct {
	needsPostcard bool
}

type gameAssetSpec struct {
	filename    string
	contentType string
	firstLight  string
	secondLight string
}

type chapterSpec struct {
	id               string
	tokens           map[string]struct{}
	route            [3]landmark
	keepsakes        map[string]keepsakeSpec
	privateSubdir    string
	privateURLPrefix string
	assets           map[string]gameAssetSpec
}

func (c chapterSpec) hasToken(token string) bool {
	_, ok := c.tokens[token]
	return ok
}

func (c chapterSpec) hasSpot(spot string) bool {
	for _, lm := range c.route {
		if lm.spot == spot {
			return true
		}
	}
	return false
}

func (c chapterSpec) keepsake(id string) (keepsakeSpec, bool) {
	spec, ok := c.keepsakes[id]
	return spec, ok
}

type echoSpec struct {
	id          string
	fromChapter string
	toChapter   string
}

const defaultChapter = "changan"

var allChapters = [...]string{"changan", "harbor", "chongqing"}

// Strict allowlists: never join user input directly into filesystem paths or SQL identifiers.
var gameChapters = map[string]chapterSpec{
	"changan": {
		id: "changan",
		tokens: map[string]struct{}{
			"moon":   {},
			"fish":   {},
			"flower": {},
		},
		route: [3]landmark{
			{spot: "tower", clue: "七层叠起，藏一城暮色。"},
			{spot: "hall", clue: "飞檐向上挑，窗里灯火正好。"},
			{spot: "moon", clue: "不用火点，夜夜照长安。"},
		},
		keepsakes: map[string]keepsakeSpec{
			"jade_hare": {needsPostcard: false},
			"silk_map":  {needsPostcard: false},
			"ink_bell":  {needsPostcard: true},
		},
		privateSubdir:    "private/game/changan",
		privateURLPrefix: "/_private_media/game/changan/",
		assets: map[string]gameAssetSpec{
			"travelers": {filename: "travelers.svg", contentType: "image/svg+xml"},
			"twins":     {filename: "twins.webp", contentType: "image/webp", firstLight: "moon", secondLight: "moon"},
			"carps":     {filename: "carps.webp", contentType: "image/webp", firstLight: "fish", secondLight: "fish"},
			"bloom":     {filename: "bloom.webp", contentType: "image/webp", firstLight: "flower", secondLight: "flower"},
			"gate":      {filename: "gate.webp", contentType: "image/webp", firstLight: "fish", secondLight: "moon"},
			"scent":     {filename: "scent.webp", contentType: "image/webp", firstLight: "flower", secondLight: "moon"},
			"tide":      {filename: "tide.webp", contentType: "image/webp", firstLight: "fish", secondLight: "flower"},
		},
	},
	"harbor": {
		id: "harbor",
		tokens: map[string]struct{}{
			"beacon": {},
			"shell":  {},
			"sail":   {},
		},
		route: [3]landmark{
			{spot: "lighthouse", clue: "独守礁石尖，转着光替归船数浪。"},
			{spot: "pier", clue: "木桩插进退潮处，屋檐挂满咸风。"},
			{spot: "boathouse", clue: "门开向海面，里头歇着收好帆的木船。"},
		},
		keepsakes: map[string]keepsakeSpec{
			"salt_bottle":   {needsPostcard: false},
			"brass_compass": {needsPostcard: false},
			"tide_shell":    {needsPostcard: true},
		},
		privateSubdir:    "private/game/harbor",
		privateURLPrefix: "/_private_media/game/harbor/",
		assets: map[string]gameAssetSpec{
			"travelers":     {filename: "travelers.svg", contentType: "image/svg+xml"},
			"harbor_twins":  {filename: "harbor_twins.webp", contentType: "image/webp", firstLight: "beacon", secondLight: "beacon"},
			"harbor_shells": {filename: "harbor_shells.webp", contentType: "image/webp", firstLight: "shell", secondLight: "shell"},
			"harbor_sails":  {filename: "harbor_sails.webp", contentType: "image/webp", firstLight: "sail", secondLight: "sail"},
			"harbor_glint":  {filename: "harbor_glint.webp", contentType: "image/webp", firstLight: "beacon", secondLight: "shell"},
			"harbor_home":   {filename: "harbor_home.webp", contentType: "image/webp", firstLight: "beacon", secondLight: "sail"},
			"harbor_wake":   {filename: "harbor_wake.webp", contentType: "image/webp", firstLight: "sail", secondLight: "shell"},
		},
	},
	"chongqing": {
		id: "chongqing",
		tokens: map[string]struct{}{
			"tram":     {},
			"camellia": {},
			"bridge":   {},
		},
		route: [3]landmark{
			{spot: "cableway", clue: "一根细索牵两岸，灯箱悬在江雾里。"},
			{spot: "stilthouse", clue: "层层木楼贴崖生，灯火顺着山势爬。"},
			{spot: "bridge", clue: "长虹横过两江口，车灯落进水波里。"},
		},
		keepsakes: map[string]keepsakeSpec{
			"tram_ticket":  {needsPostcard: false},
			"camellia_pin": {needsPostcard: false},
			"rain_charm":   {needsPostcard: true},
		},
		privateSubdir:    "private/game/chongqing",
		privateURLPrefix: "/_private_media/game/chongqing/",
		assets: map[string]gameAssetSpec{
			"travelers":     {filename: "travelers.svg", contentType: "image/svg+xml"},
			"cq_gondolas":   {filename: "cq_gondolas.webp", contentType: "image/webp", firstLight: "tram", secondLight: "tram"},
			"cq_camellias":  {filename: "cq_camellias.webp", contentType: "image/webp", firstLight: "camellia", secondLight: "camellia"},
			"cq_arches":     {filename: "cq_arches.webp", contentType: "image/webp", firstLight: "bridge", secondLight: "bridge"},
			"cq_mist":       {filename: "cq_mist.webp", contentType: "image/webp", firstLight: "camellia", secondLight: "tram"},
			"cq_crossing":   {filename: "cq_crossing.webp", contentType: "image/webp", firstLight: "bridge", secondLight: "tram"},
			"cq_reflection": {filename: "cq_reflection.webp", contentType: "image/webp", firstLight: "bridge", secondLight: "camellia"},
		},
	},
}

var gameEchoes = map[string]echoSpec{
	"changan_to_harbor":    {id: "changan_to_harbor", fromChapter: "changan", toChapter: "harbor"},
	"harbor_to_chongqing":  {id: "harbor_to_chongqing", fromChapter: "harbor", toChapter: "chongqing"},
	"chongqing_to_changan": {id: "chongqing_to_changan", fromChapter: "chongqing", toChapter: "changan"},
}
