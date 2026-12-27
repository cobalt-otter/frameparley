// FrameParley is a private, self-hosted video review service.
package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/cobalt-otter/frameparley/internal/review"
)

//go:embed web/index.html web/logo.svg web/style.css
//go:embed web/app.js web/api.js web/player.js web/marks.js web/ui.js
//go:embed web/discussion.js web/dialogs.js web/export.js
var web embed.FS

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
func run() error {
	listen := flag.String("listen", "127.0.0.1:8787", "HTTP listen address")
	dir := flag.String("data", "data", "private storage directory")
	public := flag.String("origin", "", "external https://host for a trusted reverse proxy")
	max := flag.Int64("max-mib", 1024, "maximum video size in MiB (1–16384)")
	version := flag.Bool("version", false, "print the version and exit")
	flag.Parse()
	if *version {
		fmt.Println("FrameParley 0.1.0")
		return nil
	}
	if *max < 1 || *max > 16384 {
		return errors.New("-max-mib must be between 1 and 16384")
	}
	ln, err := net.Listen("tcp", *listen)
	if err != nil {
		return err
	}
	defer ln.Close()
	origin, err := review.Origin(ln.Addr().String(), *public)
	if err != nil {
		return err
	}
	store, err := review.Open(*dir)
	if err != nil {
		return err
	}
	defer store.Close()
	assets, err := fs.Sub(web, "web")
	if err != nil {
		return err
	}
	srv := &review.Server{Store: store, Origin: origin, UploadLimit: *max << 20, Assets: assets}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	httpServer := &http.Server{
		Handler: srv.Handler(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 30 * time.Minute, WriteTimeout: 31 * time.Minute,
		IdleTimeout: 75 * time.Second, MaxHeaderBytes: 32 << 10,
		BaseContext: func(net.Listener) context.Context { return ctx },
	}
	done := make(chan error, 1)
	go func() { done <- httpServer.Serve(ln) }()
	fmt.Printf("FrameParley 0.1.0 at %s\nCreation key file: %s\n", origin, filepath.Join(*dir, "create.key"))
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		grace, stop := context.WithTimeout(context.Background(), 10*time.Second)
		defer stop()
		if err = httpServer.Shutdown(grace); err != nil {
			return httpServer.Close()
		}
		return nil
	}
}
