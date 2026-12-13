package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"babylog/internal/api"
	"babylog/internal/push"
	"babylog/internal/store"
	"babylog/internal/web"
)

func dbPath() string {
	if p := os.Getenv("BABYLOG_DB"); p != "" {
		return p
	}
	return "./data/babylog.db"
}

func main() {
	if len(os.Args) > 1 {
		if os.Args[1] != "backup" || len(os.Args) != 3 {
			fmt.Fprintln(os.Stderr, "usage: babylog [backup <file>]")
			os.Exit(2)
		}
		if err := backup(os.Args[2]); err != nil {
			fmt.Fprintln(os.Stderr, "backup:", err)
			os.Exit(1)
		}
		return
	}
	serve()
}

func backup(dest string) error {
	if _, err := os.Stat(dbPath()); err != nil {
		return err // don't create an empty DB just to back it up
	}
	st, err := store.Open(dbPath())
	if err != nil {
		return err
	}
	defer func() { _ = st.Close() }()
	return st.Backup(context.Background(), dest)
}

// setupLogger installs a JSON logger on stderr. BABYLOG_LOG_LEVEL: debug|info|warn|error (default info).
func setupLogger() {
	var level slog.Level
	if err := level.UnmarshalText([]byte(os.Getenv("BABYLOG_LOG_LEVEL"))); err != nil {
		level = slog.LevelInfo // empty or unknown value
	}
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: level})))
}

func serve() {
	setupLogger()
	addr := os.Getenv("BABYLOG_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	spa, err := fs.Sub(web.Dist, "dist")
	if err != nil {
		slog.Error("embed", "err", err)
		os.Exit(1)
	}
	st, err := store.Open(dbPath())
	if err != nil {
		slog.Error("db", "err", err)
		os.Exit(1)
	}
	defer func() { _ = st.Close() }()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	ps, err := push.New(ctx, st, os.Getenv("BABYLOG_VAPID_SUBJECT"), nil)
	if err != nil {
		slog.Error("push", "err", err)
		os.Exit(1)
	}
	pushDone := make(chan struct{})
	go func() { defer close(pushDone); ps.Run(ctx) }()
	srv := &http.Server{
		Addr:              addr,
		Handler:           api.NewHandler(spa, st, api.Options{SetupToken: os.Getenv("BABYLOG_SETUP_TOKEN"), Push: ps}),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       time.Minute,
		IdleTimeout:       2 * time.Minute,
		// Cancels SSE streams on shutdown so Shutdown doesn't wait for them.
		BaseContext: func(net.Listener) context.Context { return ctx },
	}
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
	<-pushDone
}
