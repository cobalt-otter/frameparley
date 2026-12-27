package review

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"
)

type testServer struct {
	base  string
	store *Store
	key   string
}

func serve(t *testing.T, dir string) *testServer {
	t.Helper()
	store, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	key, err := os.ReadFile(filepath.Join(dir, "create.key"))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewUnstartedServer(nil)
	base := "http://" + server.Listener.Addr().String()
	origin, _ := url.Parse(base)
	server.Config.Handler = (&Server{Store: store, Origin: origin, UploadLimit: 24, Assets: fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte("Studio")}}}).Handler()
	server.Start()
	t.Cleanup(func() {
		server.Close()
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	})
	return &testServer{base, store, strings.TrimSpace(string(key))}
}

type client struct {
	url, room, actor, token string
}

func (c client) request(method, path string, body any) *http.Request {
	var reader io.Reader
	mime := "application/json"
	if buf, ok := body.([]byte); ok {
		reader = bytes.NewReader(buf)
		mime = "video/webm"
	} else if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			panic(err)
		}
		reader = bytes.NewReader(b)
	}
	r, err := http.NewRequest(method, c.url+path, reader)
	if err != nil {
		panic(err)
	}
	r.Header.Set("X-FrameParley", "1")
	r.Header.Set("Content-Type", mime)
	r.Header.Set("X-Actor", c.actor)
	if c.token != "" {
		r.AddCookie(&http.Cookie{Name: cookieName(c.room), Value: c.token})
	}
	return r
}
func check(t *testing.T, r *http.Request, code int) (string, http.Header) {
	t.Helper()
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != code {
		t.Fatalf("%s %s got %d want %d", r.Method, r.URL.Path, res.StatusCode, code)
	}
	return string(b), res.Header
}
func jsonReply(t *testing.T, r *http.Request) result {
	t.Helper()
	body, _ := check(t, r, 200)
	var reply result
	if err := json.Unmarshal([]byte(body), &reply); err != nil {
		t.Fatal(err)
	}
	return reply
}
func (s *testServer) create(t *testing.T) client {
	c := client{url: s.base}
	reply := jsonReply(t, c.request("POST", "/api/rooms", map[string]string{"name": "Cut", "owner": "Owner", "key": s.key}))
	c.actor, c.room, c.token = reply.Me, reply.Room.ID, reply.Token
	c.url += "/api/rooms/" + c.room + "/"
	return c
}
func (c client) invite(t *testing.T, role string) client {
	d := jsonReply(t, c.request("POST", "actions", action{Type: "invite", Name: role, Role: role}))
	c.actor, c.token = d.ID, d.Token
	return c
}

const uploadPath = "versions?name=v1&duration=10000"
const clip = "opaque bytes, no decoder"

func (c client) upload(t *testing.T) string {
	return jsonReply(t, c.request("POST", uploadPath, []byte(clip))).ID
}

func TestBoundedUploadAndRanges(t *testing.T) {
	s := serve(t, t.TempDir())
	owner := s.create(t)
	for _, chunked := range []bool{false, true} {
		req := owner.request("POST", uploadPath, []byte(clip+"!"))
		if chunked {
			req.ContentLength = -1
		}
		check(t, req, 413)
	}
	check(t, owner.request("POST", uploadPath, []byte{}), 400)
	bad := owner.request("POST", uploadPath, []byte(clip))
	bad.Header.Set("Content-Type", "text/html")
	check(t, bad, 415)
	check(t, owner.request("POST", "versions?name=v&duration=-1", []byte("x")), 400)
	files, err := os.ReadDir(filepath.Join(s.store.dir, "media"))
	if err != nil || len(files) > 0 {
		t.Fatal("upload debris", err)
	}
	id := owner.upload(t)
	viewer := owner.invite(t, "viewer")
	for _, row := range []struct {
		header string
		code   int
		want   string
	}{
		{"", 200, clip}, {"bytes=0-2", 206, "opa"}, {"bytes=18-", 206, "ecoder"}, {"bytes=-7", 206, "decoder"},
		{"bytes=99-", 416, ""}, {"bytes=0-3,8-10", 416, ""}, {"bytes=foo", 416, ""},
	} {
		req := viewer.request("GET", "media/"+id, nil)
		req.Header.Set("Range", row.header)
		body, h := check(t, req, row.code)
		if row.code != 416 && (body != row.want || h.Get("Content-Type") != "video/webm" || h.Get("Accept-Ranges") != "bytes") {
			t.Fatalf("range %s returned %q %v", row.header, body, h)
		}
		if row.code == 206 && !strings.HasSuffix(h.Get("Content-Range"), "/24") {
			t.Error(h)
		}
	}
	body, h := check(t, viewer.request("HEAD", "media/"+id, nil), 200)
	if body != "" || h.Get("Content-Length") != "24" {
		t.Fatal(h)
	}
	if err := os.Remove(filepath.Join(s.store.dir, "media", id+".bin")); err != nil {
		t.Fatal(err)
	}
	check(t, viewer.request("GET", "media/"+id, nil), 404)
}

func TestScopeAndRevocation(t *testing.T) {
	s := serve(t, t.TempDir())
	a, b := s.create(t), s.create(t)
	reviewer := a.invite(t, "reviewer")
	viewer := a.invite(t, "viewer")
	version := a.upload(t)
	other := b.upload(t)
	media := "media/" + version
	check(t, a.request("GET", "media/"+other, nil), 404)
	check(t, b.request("GET", media, nil), 404)
	for _, token := range []string{b.token, "", opaque(32)} {
		c := a
		c.token = token
		check(t, c.request("GET", "state", nil), 401)
		check(t, c.request("GET", media, nil), 401)
		check(t, c.request("POST", "session", map[string]string{"token": token}), 401)
	}
	note := action{Type: "note", Text: "Private", Version: version, Start: 10, End: 50}
	check(t, viewer.request("POST", "actions", note), 403)
	check(t, reviewer.request("POST", uploadPath, []byte("x")), 403)
	check(t, reviewer.request("POST", "actions", action{Type: "invite", Role: "owner", Name: "Editor"}), 403)
	check(t, a.request("POST", "actions", action{Type: "invite", Role: "owner", Name: "Editor"}), 400)
	check(t, a.request("POST", "actions", action{Type: "invite", Role: "viewer", Name: "Reviewer"}), 409)
	check(t, a.request("POST", "actions", action{Type: "revoke", Member: a.actor}), 404)
	spoof := reviewer.request("POST", "actions", note)
	spoof.Header.Set("X-Actor", a.actor)
	check(t, spoof, 409)
	d := jsonReply(t, reviewer.request("POST", "actions", note))
	post := d.Room.Versions[0].Threads[0].Posts[0]
	if post.Author != reviewer.actor {
		t.Fatal(post)
	}
	edit := action{Type: "edit", Text: "Changed", Post: post.ID, Thread: d.ID, Version: version}
	check(t, a.request("POST", "actions", edit), 403)
	check(t, reviewer.request("POST", "actions", edit), 200)
	check(t, reviewer.request("POST", "actions", edit), 409)
	body, _ := check(t, viewer.request("GET", "state", nil), 200)
	if !strings.Contains(body, "Changed") {
		t.Fatal("lost edit")
	}
	for _, secret := range []string{a.token, digest(a.token), reviewer.token, viewer.token, s.key, "Digests"} {
		if strings.Contains(body, secret) {
			t.Fatal("credential disclosed in state")
		}
	}
	body, _ = check(t, b.request("GET", "state", nil), 200)
	if strings.Contains(body, "Changed") {
		t.Fatal("room leak")
	}
	d = jsonReply(t, viewer.request("GET", "state", nil))
	req := reviewer.request("GET", fmt.Sprintf("state?after=%d", d.Room.Revision), nil)
	result := make(chan int, 1)
	go func() {
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			result <- 0
			return
		}
		defer res.Body.Close()
		result <- res.StatusCode
	}()
	check(t, a.request("POST", "actions", action{Type: "revoke", Member: reviewer.actor}), 200)
	select {
	case code := <-result:
		if code != 401 {
			t.Fatalf("revoked poll %d", code)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("poll did not complete")
	}
	check(t, reviewer.request("POST", "actions", note), 401)
	check(t, reviewer.request("GET", media, nil), 401)
	check(t, viewer.request("GET", media, nil), 200)
}
func TestValidationAndOrigins(t *testing.T) {
	s := serve(t, t.TempDir())
	owner := s.create(t)
	version := owner.upload(t)
	for _, a := range []action{
		{Type: "note", Text: "x", End: 10001}, {Type: "note", Text: "x", Start: 4, End: 2},
		{Type: "note", Text: "x", Start: -1}, {Type: "note", Text: "\u202E"},
		{Type: "note", Text: strings.Repeat("u", 3001)}, {Type: "note", Text: "   "},
		{Type: "note", Text: "x", Marks: []Mark{{Type: "pin", Color: "mint", X: 1.1}}},
		{Type: "note", Text: "x", Marks: []Mark{{Type: "arrow", Color: "orange", X: .5, U: .5}}},
		{Type: "note", Text: "x", Marks: []Mark{{Type: "script", Color: "mint"}}},
		{Type: "note", Text: "x", Marks: make([]Mark, 13)},
		{Type: "decision", Value: "publish"},
	} {
		a.Version = version
		check(t, owner.request("POST", "actions", a), 400)
	}
	check(t, owner.request("POST", "actions", map[string]string{"unknown": "field"}), 400)
	check(t, owner.request("POST", "actions", map[string]string{"text": strings.Repeat("x", 70000)}), 400)
	check(t, client{url: s.base}.request("POST", "/api/rooms", map[string]string{"name": "x", "owner": "y", "key": "bad"}), 403)
	for k, v := range map[string]string{"Origin": "https://foreign.invalid", "Sec-Fetch-Site": "cross-site", "X-FrameParley": ""} {
		req := owner.request("POST", "actions", nil)
		req.Header.Set(k, v)
		check(t, req, 403)
	}
	req := owner.request("GET", "state", nil)
	req.Host = "foreign.invalid"
	check(t, req, 403)
	_, h := check(t, owner.request("POST", "session", map[string]string{"token": owner.token}), 200)
	if !strings.Contains(h.Get("Set-Cookie"), "HttpOnly; SameSite=Strict") || h.Get("Referrer-Policy") != "no-referrer" || !strings.Contains(h.Get("Content-Security-Policy"), "frame-ancestors 'none'") {
		t.Fatal("missing protection")
	}
	for _, bad := range []string{"", "http://host", "https://host/path", "https://user@host", "https://host?x"} {
		if _, err := Origin("0.0.0.0:8787", bad); err == nil {
			t.Fatal("accepted", bad)
		}
	}
	if _, err := Origin("127.0.0.1:8787", ""); err != nil {
		t.Fatal(err)
	}
	u, err := Origin("0.0.0.0:8787", "https://host")
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	(&Server{Origin: u}).issue(w, "abc", "key")
	if !w.Result().Cookies()[0].Secure {
		t.Error("HTTPS session lacks Secure")
	}
}

func TestSimultaneousNotesPersist(t *testing.T) {
	dir := t.TempDir()
	var owner client
	t.Run("write", func(t *testing.T) {
		s := serve(t, dir)
		owner = s.create(t)
		version := owner.upload(t)
		var wg sync.WaitGroup
		for i := range 20 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				a := action{Type: "note", Version: version, Text: fmt.Sprint(i)}
				res, err := http.DefaultClient.Do(owner.request("POST", "actions", a))
				if err != nil {
					t.Error(err)
					return
				}
				defer res.Body.Close()
				if res.StatusCode != 200 {
					t.Error(res.Status)
				}
			}()
		}
		wg.Wait()
	})
	s := serve(t, dir)
	owner.url = s.base + "/api/rooms/" + owner.room + "/"
	d := jsonReply(t, owner.request("GET", "state", nil))
	if len(d.Room.Versions[0].Threads) != 20 || d.Room.Revision != 22 {
		t.Fatal("concurrent writes lost")
	}
}

func TestLeaveOnlyClearsMatchingIdentity(t *testing.T) {
	s := serve(t, t.TempDir())
	owner := s.create(t)
	guest := owner.invite(t, "reviewer")
	for _, actor := range []string{guest.actor, "", s.create(t).actor} {
		req := owner.request("POST", "leave", nil)
		req.Header.Set("X-Actor", actor)
		_, h := check(t, req, 409)
		if len(h.Values("Set-Cookie")) != 0 {
			t.Fatal("identity mismatch changed the cookie")
		}
	}
	_, h := check(t, owner.request("POST", "leave", nil), 204)
	cookies := (&http.Response{Header: h}).Cookies()
	if len(cookies) != 1 || cookies[0].Name != cookieName(owner.room) || cookies[0].Value != "" || cookies[0].MaxAge >= 0 {
		t.Error("matching identity did not expire its room cookie")
	}
}

func TestStaleStateRequestCannotReadAnotherIdentity(t *testing.T) {
	s := serve(t, t.TempDir())
	owner := s.create(t)
	guest := owner.invite(t, "reviewer")
	for _, path := range []string{"state", "state?after=2"} {
		req := owner.request("GET", path, nil)
		req.Header.Set("X-Actor", guest.actor)
		body, _ := check(t, req, 409)
		if strings.Contains(body, owner.actor) {
			t.Error("mismatched request returned the new identity")
		}
	}
	req := owner.request("GET", "state", nil)
	req.Header.Del("X-Actor")
	check(t, req, 200)
}
