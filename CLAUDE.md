# The rules of this project

## Everything is written in English

Every text this repository holds is in English. That covers, with no exceptions:

- the documentation: `README.md`, everything under `docs/`, every other `.md`;
- the code: comments, names of identifiers, strings of the interface, messages of
  errors and warnings;
- the demo document `src/example.md` and the fixtures of the tests;
- the configuration and the scripts: `package.json`, `vite.config.ts`, the
  workflows under `.github/`, `scripts/`;
- `index.html`, the `lang` attribute included.

**The one exception is an additional language of the interface.** If the
application ever gets a translation, its strings live in the files of that
translation and are written in that language. Everything around them — the keys,
the comments, the names of the files — stays English.

**Text that is data is not an exception but is named as one.** A couple of test
fixtures are deliberately not in Latin letters, because the parsing promises to
keep non-Latin headings reachable by an anchor and to give a remark for an
unfamiliar view key in any alphabet. Such a fixture carries an English comment
saying why it is there. Do not add new non-Latin text anywhere else.

## Git is in English

- the messages of the commits, their subject and their body;
- the names of the branches;
- the titles and the descriptions of the pull requests;
- the comments of a review and the texts of the tags.

A commit message says what changed and why, in the imperative, in English.

## Before a commit

`npm run check` — the check of the types, the contract of contrast and the tests.
It is the only check: there is no formatter in the project, and none is to be
added.
