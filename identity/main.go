package main

import (
	"log"
	"note-atlas"
	"os"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "import-identity" {
		if len(os.Args) != 3 {
			log.Fatal("usage: import-identity <new-sqlite-path>")
		}
		if err := noteatlas.ImportIdentity(os.Args[2]); err != nil {
			log.Fatal(err)
		}
		return
	}
	noteatlas.RunIdentity()
}
