package review

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"

	bolt "go.etcd.io/bbolt"
)

var rooms = []byte("rooms-v1")

type Store struct {
	db      *bolt.DB
	dir     string
	admin   string
	mu      sync.Mutex
	changed chan struct{}
}

func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(filepath.Join(dir, "media"), 0700); err != nil {
		return nil, err
	}
	db, err := bolt.Open(filepath.Join(dir, "reviews.db"), 0600, &bolt.Options{Timeout: time.Second})
	if err != nil {
		return nil, err
	}
	if err = db.Update(func(tx *bolt.Tx) error { _, err := tx.CreateBucketIfNotExists(rooms); return err }); err != nil {
		db.Close()
		return nil, err
	}
	keyFile := filepath.Join(dir, "create.key")
	k, err := os.ReadFile(keyFile)
	if errors.Is(err, os.ErrNotExist) {
		k = []byte(opaque(32) + "\n")
		err = os.WriteFile(keyFile, k, 0600)
	}
	if err != nil || len(k) != 44 || k[43] != '\n' {
		db.Close()
		return nil, fmt.Errorf("cannot load creation key at %s", keyFile)
	}
	return &Store{db: db, dir: dir, admin: digest(string(k[:43])), changed: make(chan struct{})}, nil
}
func (s *Store) Close() error { return s.db.Close() }
func (s *Store) watch() <-chan struct{} {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.changed
}
func (s *Store) update(fn func(*bolt.Bucket) error) error {
	err := s.db.Update(func(tx *bolt.Tx) error { return fn(tx.Bucket(rooms)) })
	if err == nil {
		s.mu.Lock()
		close(s.changed)
		s.changed = make(chan struct{})
		s.mu.Unlock()
	}
	return err
}
func save(b *bolt.Bucket, r *record) error {
	r.Room.Revision++
	body, err := json.Marshal(r)
	if err != nil {
		return err
	}
	if len(body) > 8<<20 {
		return limit
	}
	return b.Put([]byte(r.Room.ID), body)
}
func (s *Store) create(name, owner string) (result, error) {
	if !valid(name, 100, false) || !valid(owner, 40, false) {
		return result{}, invalid
	}
	r := &record{Room: Room{ID: id(), Name: name, Versions: []Version{}}, Digests: make(map[string]string)}
	me, token := r.add(owner, "owner")
	err := s.update(func(b *bolt.Bucket) error {
		if b.Get([]byte(r.Room.ID)) != nil {
			return conflict
		}
		return save(b, r)
	})
	return result{Room: &r.Room, Me: me, Token: token}, err
}

// Authorize against the same snapshot used for the read or write. In particular,
// writers cannot use a stale read after another request revoked their link.
func (s *Store) access(rid, token, actor string, change func(*record, *Member, *result) error) (result, error) {
	var out result
	visit := func(b *bolt.Bucket) error {
		var r record
		data := b.Get([]byte(rid))
		if data == nil {
			return locked
		}
		if err := json.Unmarshal(data, &r); err != nil {
			return err
		}
		me, err := r.identify(token)
		if err != nil {
			return err
		}
		out = result{Room: &r.Room, Me: me.ID}
		// A fresh navigation can discover its identity. Existing tabs must
		// still match the shared browser cookie on reads as well as writes.
		if (change != nil || actor != "") && actor != me.ID {
			return identityChanged
		}
		if change == nil {
			return nil
		}
		if err = change(&r, me, &out); err != nil {
			return err
		}
		return save(b, &r)
	}
	var err error
	if change != nil {
		err = s.update(visit)
	} else {
		err = s.db.View(func(tx *bolt.Tx) error { return visit(tx.Bucket(rooms)) })
	}
	return out, err
}
