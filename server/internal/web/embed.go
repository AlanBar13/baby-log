// Package web embeds the built SPA (copied from web/build by the Makefile).
package web

import "embed"

//go:embed all:dist
var Dist embed.FS
