package review

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type Server struct {
	Store       *Store
	Origin      *url.URL
	UploadLimit int64
	Assets      fs.FS
	uploads     chan struct{}
}

type endpoint func(http.ResponseWriter, *http.Request) error

func (s *Server) Handler() http.Handler {
	s.uploads = make(chan struct{}, 2)
	mux := http.NewServeMux()
	handle := func(pattern string, fn endpoint) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			if err := fn(w, r); err != nil {
				var p *problem
				if !errors.As(err, &p) {
					log.Printf("storage failure: %v", err)
					p = &problem{500, "Storage unavailable. Check the server and free space."}
				}
				if p == identityChanged {
					w.Header().Set("X-FrameParley-Session", "changed")
				}
				http.Error(w, p.message, p.status)
			}
		})
	}
	handle("POST /api/rooms", s.create)
	const base = "/api/rooms/{room}/"
	handle("POST "+base+"session", s.session)
	handle("POST "+base+"leave", s.leave)
	handle("POST "+base+"actions", s.actions)
	handle("POST "+base+"versions", s.upload)
	handle("GET "+base+"state", s.state)
	handle("GET "+base+"media/{version}", s.media)
	mux.HandleFunc("GET /api/info", func(w http.ResponseWriter, r *http.Request) { send(w, map[string]int64{"uploadLimit": s.UploadLimit}) })
	files := http.FileServerFS(s.Assets)
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" && strings.HasSuffix(r.URL.Path, "/") {
			http.NotFound(w, r)
			return
		}
		files.ServeHTTP(w, r)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		if !strings.EqualFold(r.Host, s.Origin.Host) ||
			(r.Header.Get("Origin") != "" && r.Header.Get("Origin") != s.Origin.String()) ||
			(r.Method == "POST" && (r.Header.Get("X-FrameParley") != "1" || r.Header.Get("Sec-Fetch-Site") == "cross-site")) {
			http.Error(w, "Use the configured FrameParley origin.", http.StatusForbidden)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func send(w http.ResponseWriter, v any) error {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
	return nil
}
func decode(w http.ResponseWriter, r *http.Request, dst any) error {
	if r.Header.Get("Content-Type") != "application/json" {
		return invalid
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
	d.DisallowUnknownFields()
	if d.Decode(dst) != nil || d.Decode(new(any)) != io.EOF {
		return invalid
	}
	return nil
}
func cookieName(room string) string { return "fp_" + room }
func (s *Server) issue(w http.ResponseWriter, rid, token string) {
	age := 30 * 24 * 3600
	if token == "" {
		age = -1
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName(rid), Value: token, Path: "/api/rooms/" + rid + "/", HttpOnly: true, MaxAge: age, SameSite: http.SameSiteStrictMode, Secure: s.Origin.Scheme == "https"})
}
func token(r *http.Request) string {
	c, err := r.Cookie(cookieName(r.PathValue("room")))
	if err != nil {
		return ""
	}
	return c.Value
}
func (s *Server) create(w http.ResponseWriter, r *http.Request) error {
	var body struct{ Name, Owner, Key string }
	if err := decode(w, r, &body); err != nil {
		return err
	}
	if subtle.ConstantTimeCompare([]byte(digest(strings.TrimSpace(body.Key))), []byte(s.Store.admin)) != 1 {
		return &problem{403, "Check the creation key in your server data folder."}
	}
	out, err := s.Store.create(strings.TrimSpace(body.Name), strings.TrimSpace(body.Owner))
	if err != nil {
		return err
	}
	s.issue(w, out.Room.ID, out.Token)
	return send(w, out)
}
func (s *Server) session(w http.ResponseWriter, r *http.Request) error {
	var body struct{ Token string }
	if err := decode(w, r, &body); err != nil {
		return err
	}
	rid := r.PathValue("room")
	out, err := s.Store.access(rid, body.Token, "", nil)
	if err != nil {
		return err
	}
	s.issue(w, rid, body.Token)
	return send(w, out)
}
func (s *Server) leave(w http.ResponseWriter, r *http.Request) error {
	rid := r.PathValue("room")
	out, err := s.Store.access(rid, token(r), "", nil)
	if err != nil {
		return err
	}
	if r.Header.Get("X-Actor") != out.Me {
		return identityChanged
	}
	s.issue(w, rid, "")
	w.WriteHeader(204)
	return nil
}
func (s *Server) actions(w http.ResponseWriter, r *http.Request) error {
	var a action
	if err := decode(w, r, &a); err != nil {
		return err
	}
	out, err := s.Store.access(r.PathValue("room"), token(r), r.Header.Get("X-Actor"), func(rec *record, me *Member, out *result) error { return rec.apply(me, a, out) })
	if err != nil {
		return err
	}
	return send(w, out)
}
func (s *Server) state(w http.ResponseWriter, r *http.Request) error {
	after := r.URL.Query().Get("after")
	timer := time.NewTimer(20 * time.Second)
	defer timer.Stop()
	for {
		changed := s.Store.watch()
		out, err := s.Store.access(r.PathValue("room"), token(r), r.Header.Get("X-Actor"), nil)
		if err != nil {
			return err
		}
		if after != strconv.FormatUint(out.Room.Revision, 10) || out.Me != r.Header.Get("X-Actor") {
			return send(w, out)
		}
		select {
		case <-changed:
			continue
		case <-r.Context().Done():
			return nil
		case <-timer.C:
			w.WriteHeader(http.StatusNoContent)
			return nil
		}
	}
}

func Origin(address, public string) (*url.URL, error) {
	if public == "" {
		if !strings.HasPrefix(address, "127.0.0.1:") && !strings.HasPrefix(address, "[::1]:") {
			return nil, errors.New("set -origin https://your-host for a private TLS proxy before binding beyond loopback")
		}
		public = "http://" + address
	}
	u, err := url.Parse(public)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery ||
		(u.Scheme != "https" && !(u.Scheme == "http" && u.Host == address && (u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"))) {
		return nil, fmt.Errorf("expected an HTTPS origin without a path or the exact loopback HTTP address")
	}
	return u, nil
}
