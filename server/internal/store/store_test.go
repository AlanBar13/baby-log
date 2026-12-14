package store

import (
	"context"
	"path/filepath"
	"slices"
	"testing"
)

func TestVaccineDueTimes(t *testing.T) {
	st, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	seq := 0
	put := func(table, id string, deleted int, cols string) {
		seq++
		if _, err := st.DB.Exec(`INSERT INTO rows (table_name, id, household_id, hlc, device_id, deleted, server_seq, cols) VALUES (?, ?, 'h', 'x', 'd', ?, ?, ?)`,
			table, id, deleted, seq, cols); err != nil {
			t.Fatal(err)
		}
	}
	const day = 86400000
	put("babies", "b1", 0, `{"birth_at":1000000}`)
	put("babies", "b2", 0, `{"birth_at":null}`) // no birth_at: excluded
	put("vaccine_catalog", "c1", 0, `{"recommended_age_days":0}`)
	put("vaccine_catalog", "c2", 0, `{"recommended_age_days":60}`)
	put("vaccine_catalog", "c3", 0, `{"recommended_age_days":120}`)
	put("vaccine_catalog", "c4", 1, `{"recommended_age_days":180}`) // deleted: excluded
	put("vaccine_catalog", "c5", 0, `{"recommended_age_days":null}`)
	put("vaccine_doses", "d1", 0, `{"catalog_id":"c1","baby_id":"b1"}`) // applied: excludes c1
	put("vaccine_doses", "bad", 0, `{oops`)
	put("babies", "bad", 0, `{oops`)
	put("vaccine_catalog", "bad", 0, `not json`)
	put("vaccine_doses", "d2", 1, `{"catalog_id":"c2","baby_id":"b1"}`) // deleted: c2 stays
	got, err := st.VaccineDueTimes(context.Background(), "h")
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(got)
	want := []int64{1000000 + 60*day, 1000000 + 120*day}
	if !slices.Equal(got, want) {
		t.Fatalf("got %v want %v", got, want)
	}
}
