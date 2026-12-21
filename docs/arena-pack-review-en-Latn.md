# Arena pack review: en-Latn

Pack ID reviewed: `en-Latn`. This review covers this single pack only, as requested in issue 11. English was chosen because the reviewer reads English fluently.

## Displayed language and script labels

Exact current wording in the Arena library select option (`app/play/arena-library.tsx:105` renders `{meta.label} · {meta.script}`):

```text
English · Latin
```

Where the labels come from:

- `app/play/linguistics/catalogue.ts:4` maps `en-Latn` to the language label `English`.
- `app/play/linguistics/catalogue.ts:19` maps script code `Latn` to the script name `Latin`.
- `app/play/linguistics/catalogue.ts:33` gives this pack direction `ltr`, because only the `Arab` script code is `rtl`.

Finding: both labels read correctly. `English` is the correct language name for code `en`, and `Latin` is the correct script name for code `Latn`. No label, pack ID, locale, font or direction change is proposed, and the existing interface is preserved. Library search for `Latin English` returns only this pack, which matches the displayed labels.

## One short practice prompt

Exact wording before this review, as shipped in `public/arena-corpus/v1/en-Latn.json`:

```text
Which is the oldest of Indian language?
```

Suggested correction, now applied to that shipped prompt:

```text
Which is the oldest Indian language?
```

Short explanation: `oldest of Indian language` mixes the partitive `of` with a singular noun phrase, so it does not read as fluent English. The minimal repair deletes only `of` and keeps the same meaning and the same question being asked. The alternative repair, `oldest of the Indian languages`, changes more words, so the shorter attributive form is preferred for a typing prompt. The corrected prompt is 36 characters and stays in the shortest-length group of this pack, so it is still served as a short practice prompt.

Related data change: the corpus builder counts word occurrences over accepted candidate lines, so removing one `of` from this line changes the `of` count in `en-Latn.json` from 374 to 373. Its rank and complexity band are unchanged. `scripts/arena-corpus-build.mjs` now applies the same one-line correction when rebuilding, and `public/arena-corpus/v1/NOTICE.txt` discloses it in its Changes line, so a rebuild does not silently revert the prompt.

## Source and licence for the second reviewer

- Origin: XorQA-IN questions, from IndicGenBench by Harman Singh, Nitish Gupta, Shikhar Bharadwaj, Dinesh Tewari and Partha Talukdar (2024), based on XorQA. Only train and dev questions were used.
- Pinned source: `https://github.com/google-research-datasets/indic-gen-bench/tree/c96a10d90ed9b38cc2108cac6f515a1b8bfdc230/xorqa_in` (English files `xorqa_en_train.json` and `xorqa_en_dev.json`, digests in `public/arena-corpus/v1/sources.json`).
- Licence: MIT. The full MIT text and attribution are in `public/arena-corpus/v1/NOTICE.txt`, and the pack attribution path remains `/arena-corpus/v1/NOTICE.txt`.
- The upstream input files are unchanged, so `sources.json` digests still describe the pinned inputs. The grammar correction is a local, documented transformation of one derived line, which the MIT terms permit with the copyright and permission notices retained.

## Scope note

No other pack was reviewed or changed. No interface text, pack ID, script, font, direction or corpus licence was changed. The regression test `en-Latn review pins displayed labels, corrected short prompt and provenance` in `scripts/arena-corpus.test.mjs` pins the labels, the corrected prompt, its short-prompt grouping, the `of` count and the MIT provenance.
