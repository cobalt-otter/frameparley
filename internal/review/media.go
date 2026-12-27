package review

import (
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func (s *Server) mediaPath(id string) string { return filepath.Join(s.Store.dir, "media", id+".bin") }

// Clients provide metadata. The server never interprets or runs uploaded bytes.
func (s *Server) upload(w http.ResponseWriter, r *http.Request) error {
	rid := r.PathValue("room")
	key, actor := token(r), r.Header.Get("X-Actor")
	session, err := s.Store.access(rid, key, actor, nil)
	if err != nil {
		return err
	}
	if actor != session.Me || actor != session.Room.Members[0].ID {
		return denied
	}
	if len(session.Room.Versions) >= 50 {
		return limit
	}
	q := r.URL.Query()
	v := Version{ID: id(), Name: strings.TrimSpace(q.Get("name")), MIME: r.Header.Get("Content-Type"), Threads: []Thread{}, Decisions: []Decision{}}
	v.Duration, err = strconv.ParseInt(q.Get("duration"), 10, 64)
	if err != nil || !valid(v.Name, 100, false) || v.Duration <= 0 || v.Duration > 12*3600*1000 {
		return invalid
	}
	if v.MIME != "video/mp4" && v.MIME != "video/webm" {
		return &problem{415, "Use MP4 or WebM video."}
	}
	tooBig := &problem{413, "File exceeds the server upload limit."}
	if r.ContentLength > s.UploadLimit {
		return tooBig
	}
	select {
	case s.uploads <- struct{}{}:
		defer func() { <-s.uploads }()
	default:
		return &problem{503, "Two uploads are running. Try again shortly."}
	}
	dest := s.mediaPath(v.ID)
	file, err := os.CreateTemp(filepath.Dir(dest), ".upload-")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	v.Size, err = io.Copy(file, http.MaxBytesReader(w, r.Body, s.UploadLimit))
	if err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err != nil {
		var max *http.MaxBytesError
		if errors.As(err, &max) {
			return tooBig
		}
		if errors.Is(err, io.ErrUnexpectedEOF) || r.Context().Err() != nil {
			return invalid
		}
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if v.Size == 0 {
		return invalid
	}
	if err = os.Rename(file.Name(), dest); err != nil {
		return err
	}
	v.Created = now()
	out, err := s.Store.access(rid, key, actor, func(rec *record, m *Member, out *result) error {
		if m.Role != "owner" {
			return denied
		}
		if len(rec.Room.Versions) >= 50 {
			return limit
		}
		rec.Room.Versions = append(rec.Room.Versions, v)
		out.ID = v.ID
		return nil
	})
	if err != nil {
		os.Remove(dest)
		return err
	}
	return send(w, out)
}

func (s *Server) media(w http.ResponseWriter, r *http.Request) error {
	out, err := s.Store.access(r.PathValue("room"), token(r), "", nil)
	if err != nil {
		return err
	}
	v := out.Room.version(r.PathValue("version"))
	if v == nil {
		return missing
	}
	f, err := os.Open(s.mediaPath(v.ID))
	if err != nil {
		return &problem{404, "Media unavailable. Check server storage."}
	}
	defer f.Close()
	// Bound range parsing and avoid multipart amplification on tiny files.
	if h := r.Header.Get("Range"); len(h) > 128 || strings.Contains(h, ",") {
		w.Header().Set("Content-Range", "bytes */"+strconv.FormatInt(v.Size, 10))
		return &problem{416, "Use a single byte range."}
	}
	w.Header().Set("Content-Type", v.MIME)
	w.Header().Set("Content-Disposition", "inline")
	http.ServeContent(w, r, "", time.UnixMilli(v.Created), f)
	return nil
}
