package main

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"babylog/internal/api"
	"babylog/internal/web"
)

func main() {
	addr := os.Getenv("BABYLOG_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	spa, err := fs.Sub(web.Dist, "dist")
	if err != nil {
		slog.Error("embed", "err", err)
		os.Exit(1)
	}
	srv := &http.Server{Addr: addr, Handler: api.NewHandler(spa), ReadHeaderTimeout: 10 * time.Second}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	done := make(chan struct{})
	go func() {
		defer close(done)
		<-ctx.Done()
		shCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(shCtx); err != nil {
			slog.Error("shutdown", "err", err)
		}
	}()

	slog.Info("listening", "addr", addr)
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		slog.Error("server", "err", err)
		os.Exit(1)
	}
	<-done
}
