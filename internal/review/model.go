// Package review implements room storage, authorization and the HTTP service.
package review

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type problem struct {
	status  int
	message string
}

func (p *problem) Error() string { return p.message }

var (
	invalid         = &problem{400, "Check the fields and try again."}
	denied          = &problem{403, "This invitation does not allow that action."}
	locked          = &problem{401, "Access expired or revoked. Open a valid invitation."}
	missing         = &problem{404, "Item unavailable."}
	conflict        = &problem{409, "This item changed. Refresh and check the latest review."}
	identityChanged = &problem{409, "This room switched identities in another tab. Reopen your own invitation."}
	limit           = &problem{409, "Room limit reached. Start another room."}
)

func opaque(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}
func id() string { return opaque(12) }
func now() int64 { return time.Now().UnixMilli() }
func digest(s string) string {
	sum := sha256.Sum256([]byte(s))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

type Member struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Role    string `json:"role"`
	Revoked bool   `json:"revoked"`
}
type Mark struct {
	Type  string  `json:"type"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	U     float64 `json:"u"`
	V     float64 `json:"v"`
	Color string  `json:"color"`
}
type Post struct {
	ID      string `json:"id"`
	Author  string `json:"author"`
	Text    string `json:"text"`
	Created int64  `json:"created"`
	Edit    int    `json:"edit"`
}
type Thread struct {
	ID       string `json:"id"`
	Start    int64  `json:"start"`
	End      int64  `json:"end"`
	Marks    []Mark `json:"marks"`
	Resolved bool   `json:"resolved"`
	Resolver string `json:"resolver"`
	Posts    []Post `json:"posts"`
}
type Decision struct {
	Author  string `json:"author"`
	Value   string `json:"value"`
	Created int64  `json:"created"`
}
type Version struct {
	ID        string     `json:"id"`
	Name      string     `json:"name"`
	Size      int64      `json:"size"`
	MIME      string     `json:"mime"`
	Duration  int64      `json:"duration"`
	Created   int64      `json:"created"`
	Decisions []Decision `json:"decisions"`
	Threads   []Thread   `json:"threads"`
}
type Room struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Revision uint64    `json:"revision"`
	Members  []Member  `json:"members"`
	Versions []Version `json:"versions"`
}

// Secrets never form part of the public room representation.
type record struct {
	Room    Room
	Digests map[string]string
}

func (r *record) add(name, role string) (string, string) {
	token := opaque(32)
	m := Member{ID: id(), Name: name, Role: role}
	r.Room.Members = append(r.Room.Members, m)
	r.Digests[m.ID] = digest(token)
	return m.ID, token
}
func (r *record) identify(token string) (*Member, error) {
	if len(token) != 43 {
		return nil, locked
	}
	sum := digest(token)
	for i, m := range r.Room.Members {
		if !m.Revoked && subtle.ConstantTimeCompare([]byte(r.Digests[m.ID]), []byte(sum)) == 1 {
			return &r.Room.Members[i], nil
		}
	}
	return nil, locked
}
func (r *Room) version(vid string) *Version {
	for i := range r.Versions {
		if r.Versions[i].ID == vid {
			return &r.Versions[i]
		}
	}
	return nil
}

type action struct {
	Type     string `json:"type"`
	Version  string `json:"version"`
	Thread   string `json:"thread"`
	Post     string `json:"post"`
	Edit     int    `json:"edit"`
	Start    int64  `json:"start"`
	End      int64  `json:"end"`
	Marks    []Mark `json:"marks"`
	Text     string `json:"text"`
	Resolved bool   `json:"resolved"`
	Value    string `json:"value"`
	Member   string `json:"member"`
	Name     string `json:"name"`
	Role     string `json:"role"`
}
type result struct {
	Room  *Room  `json:"room"`
	Me    string `json:"me"`
	ID    string `json:"id,omitempty"`
	Token string `json:"token,omitempty"`
}

func valid(s string, max int, multiline bool) bool {
	if s == "" || utf8.RuneCountInString(s) > max {
		return false
	}
	for _, c := range s {
		if multiline && (c == '\n' || c == '\r' || c == '\t') {
			continue
		}
		if unicode.IsControl(c) || unicode.Is(unicode.Bidi_Control, c) {
			return false
		}
	}
	return true
}
func markOK(m Mark) bool {
	if m.Color != "mint" && m.Color != "orange" && m.Color != "blue" {
		return false
	}
	if m.X < 0 || m.X > 1 || m.Y < 0 || m.Y > 1 || m.U < 0 || m.U > 1 || m.V < 0 || m.V > 1 {
		return false
	}
	switch m.Type {
	case "pin":
		return true
	case "box", "ellipse":
		return m.X != m.U && m.Y != m.V
	case "arrow":
		return m.X != m.U || m.Y != m.V
	}
	return false
}

func (r *record) apply(me *Member, a action, out *result) error {
	if me.Role == "viewer" {
		return denied
	}
	room := &r.Room
	switch a.Type {
	case "invite":
		if me.Role != "owner" {
			return denied
		}
		a.Name = strings.TrimSpace(a.Name)
		if !valid(a.Name, 40, false) || (a.Role != "viewer" && a.Role != "reviewer") {
			return invalid
		}
		if len(room.Members) >= 128 {
			return limit
		}
		for _, m := range room.Members {
			if strings.EqualFold(m.Name, a.Name) {
				return &problem{409, "Choose a distinct display name for each invitation."}
			}
		}
		out.ID, out.Token = r.add(a.Name, a.Role)
		return nil
	case "revoke":
		if me.Role != "owner" {
			return denied
		}
		for i, m := range room.Members {
			if m.ID == a.Member && m.Role != "owner" && !m.Revoked {
				room.Members[i].Revoked = true
				delete(r.Digests, m.ID)
				return nil
			}
		}
		return missing
	}
	v := room.version(a.Version)
	if v == nil {
		return missing
	}
	if a.Type == "decision" {
		if a.Value != "approved" && a.Value != "changes" && a.Value != "pending" {
			return invalid
		}
		d := Decision{me.ID, a.Value, now()}
		for i, prev := range v.Decisions {
			if prev.Author == me.ID {
				v.Decisions[i] = d
				return nil
			}
		}
		v.Decisions = append(v.Decisions, d)
		return nil
	}
	a.Text = strings.TrimSpace(a.Text)
	if a.Type != "resolve" && !valid(a.Text, 3000, true) {
		return invalid
	}
	p := Post{ID: id(), Author: me.ID, Text: a.Text, Created: now()}
	if a.Type == "note" {
		if a.Start < 0 || a.End < a.Start || a.End > v.Duration || len(a.Marks) > 12 {
			return invalid
		}
		if len(v.Threads) >= 1000 {
			return limit
		}
		for _, m := range a.Marks {
			if !markOK(m) {
				return invalid
			}
		}
		if a.Marks == nil {
			a.Marks = []Mark{}
		}
		out.ID = id()
		v.Threads = append(v.Threads, Thread{ID: out.ID, Start: a.Start, End: a.End, Marks: a.Marks, Posts: []Post{p}})
		return nil
	}
	for i := range v.Threads {
		t := &v.Threads[i]
		if t.ID != a.Thread {
			continue
		}
		switch a.Type {
		case "resolve":
			if t.Resolved == a.Resolved {
				return conflict
			}
			t.Resolved = a.Resolved
			t.Resolver = ""
			if a.Resolved {
				t.Resolver = me.ID
			}
			return nil
		case "reply":
			if len(t.Posts) >= 200 {
				return limit
			}
			t.Posts = append(t.Posts, p)
			return nil
		case "edit":
			for j, post := range t.Posts {
				if post.ID != a.Post {
					continue
				}
				if post.Author != me.ID {
					return denied
				}
				if post.Edit != a.Edit {
					return conflict
				}
				t.Posts[j].Text = a.Text
				t.Posts[j].Edit++
				return nil
			}
			return missing
		default:
			return invalid
		}
	}
	return missing
}
