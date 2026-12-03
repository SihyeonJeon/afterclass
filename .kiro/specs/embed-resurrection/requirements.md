# Requirements Document

## Introduction

Trinket (trinket.io) shut down on 31 August 2026. Lesson pages, course sites and open textbooks still contain iframes pointing at `https://trinket.io/embed/<type>/<id>`, and those iframes are dead. Afterclass is a static web app that takes a dead embed URL, a bare Trinket ID, or a block of page text containing several embeds. For each reference it checks a prebuilt index of Internet Archive Wayback captures, recovers the lesson from the capture when one exists, runs the lesson in the browser, and produces a server-free replacement that a teacher can paste where the iframe was.

Context (measured or unknown, not a guarantee):
- Measured: one sample of 60 embed IDs from public GitHub files, 41 of which the archive answered for, 9 of those 41 with a usable capture (HTTP 200, lesson object present). That is one observation with its scope. It supports no statement about all embeds, so no requirement, text or test here generalizes it. What the page says about an embed is that embed's own state.
- Measured: a real public worksheet (the Raspberry Pi Foundation Sense HAT guides, 14 distinct embeds) was read through the deployed proxy, 14 of 14, and its lessons ran in the Runner. That is one worksheet.
- Measured: a GitHub code search on 3 December 2026 found 4,536 public files containing `trinket.io/embed/python`.
- Measured: one recovered lesson ran offline with Skulpt 1.2.0 and its printed output matched CPython exactly. That is one lesson.
- Unknown: how many of the 4,536 files point to distinct embeds, how many of those embeds are captured, and the fidelity of `python3` lessons in a browser runtime.

The requirements below do not assume any of the unknown figures, and they state no rate of recovery for embeds in general.

## Glossary

- **App**: The Afterclass static web app, including the paste interface, results list, runner and report.
- **Embed_Reference**: A single occurrence of a Trinket embed in pasted text, consisting of a type segment and an ID, and optionally the original URL and its query string.
- **Trinket_ID**: A hexadecimal identifier of 10, 12 or 24 characters (`[0-9a-f]`) that names one trinket. The 24-character form is a database object ID found in `sharePage=true` addresses.
- **Type_Segment**: The path segment after `/embed/` naming the trinket type. Recognized values are `python`, `python3`, `html`, `glowscript`, `blocks`, `pygame`, `music`, `java` and `R`.
- **Reference_Parser**: The component in `core/` that finds Embed_References in pasted text.
- **Capture_Index**: The prebuilt, sharded set of files under `app/public/index/` that maps a Trinket_ID to its type, newest capture timestamp and original URL. The Capture_Index holds locations only and no lesson content.
- **Index_Lookup**: The component that resolves an Embed_Reference against the Capture_Index.
- **Reference_Status**: Exactly one of `recoverable`, `not captured` or `lookup unavailable`, assigned to an Embed_Reference.
- **Capture**: The raw Wayback Machine response body for one trinket embed page, fetched from `https://web.archive.org/web/<14-digit-timestamp>id_/<original-url>`.
- **Capture_Adapter**: The interface in `core/` through which the App obtains the text of a Capture. Two implementations exist: Manual_Adapter and Proxy_Adapter.
- **Manual_Adapter**: The Capture_Adapter in which the visitor opens the Capture in a new tab and pastes or drops the saved page source into the App.
- **Proxy_Adapter**: The Capture_Adapter that fetches a Capture through the Fetch_Proxy.
- **Fetch_Proxy**: The serverless proxy in `proxy/` that fetches allow-listed Wayback URLs and adds CORS headers.
- **Allow_List**: The rule set in `core/` that decides whether a URL may be fetched by the Fetch_Proxy.
- **Extractor**: The component in `core/` that reads a Capture as text and returns a Lesson or a typed error.
- **Lesson**: The extracted data from `trinketObject`: files (name and content), lesson name, language (`lang`), last-updated time (`lastUpdated`) and the names of the assets Trinket hosted (`assets`).
- **Capture_Page_Shape**: The layout seen in real Wayback captures (2017-2025). A plain `<script>` block holds one assignment `trinketObject = { ...JSON... };` followed by other assignments such as `draftObject   = undefined;`. Whitespace around `=` varies. The object is plain JSON written directly into the script and is not HTML-entity-escaped as a whole. Its keys include `id`, `code`, `lang`, `name`, `description`, `shortCode`, `lastUpdated`, `assets`, `settings`, `_owner`, `hash`, `snapshot` and `metrics`. There is no `files` key.
- **Code_Variant**: How the `code` string holds the lesson. Both variants are HTML-entity-escaped strings. After one level of entity decoding, variant A is the single source file as text (`main.py` for `python`) and variant B is a JSON array of `{ "name": string, "content": string }` objects. In 62 real captures, 58 were variant B and 4 were variant A. Two of the four held `&#39;` where Python needs a quote, and none held a raw quote or angle bracket.
- **Extraction_Error**: A typed error returned by the Extractor. Kinds are `no-lesson-object`, `malformed-json`, `invalid-shape` and `truncated-input`.
- **Runner**: The static page `runner.html` and its Skulpt wrapper that edits and runs Lesson code in the browser.
- **Skulpt**: The in-browser Python runtime, version 1.2.0, loaded as a static asset from `app/public/vendor/skulpt/`.
- **Fragment_Codec**: The component in `core/` that compresses Lesson code into a URL-safe string for the URL fragment and decodes it again.
- **Replacement_URL**: A URL to the Runner whose fragment holds the Fragment_Codec output for one Lesson.
- **Replacement_Snippet**: An HTML iframe element whose `src` is a Replacement_URL.
- **Fragment_Limit**: The maximum length, in characters, of an encoded fragment that the App accepts. The value is set from testing and recorded in `docs/`.
- **Fidelity_Note**: A per-Lesson statement of how reliably the Runner is known to run that Lesson.
- **Provenance_Panel**: The part of the interface that shows the capture date, the Wayback link and the archived-copy statement for a Lesson.
- **Batch_Report**: The summary and the downloadable report object produced for all Embed_References in one paste.
- **Index_Builder**: The Node script `scripts/build-index.ts` that builds the Capture_Index from the Wayback CDX API.
- **IA_Client**: The Node module `scripts/ia-client.ts` that sends requests to the Internet Archive.
- **Config**: A configuration source outside the source code that holds the Internet Archive contact URL.
- **Stock_Engine**: Skulpt 1.2.0 as currently vendored in `app/public/vendor/skulpt/`.
- **Fork_Engine**: The Skulpt fork named `skulpt-dist` version 0.11.1.34 in Trinket's published `COMPONENTS.md` (repository `trinketapp/trinket-oss`, licence CC0-1.0, fork `bower.json` licence MIT), together with `trinketapp/processing.sk` and the Trinket wrapper at `public/js/skulpt/`. The Fork_Engine is a candidate and is not adopted until Requirement 16 is satisfied.
- **Engine_Choice**: The decision which Skulpt engine (Stock_Engine, Fork_Engine, or each for named lesson types or features) the Runner uses.
- **Fidelity_Fixture**: A lesson written for this project, wrapped in the `trinketObject` page shape under `tests/fixtures/`, that exercises exactly one construct named in Requirement 16. A Fidelity_Fixture contains no code from any real Trinket lesson.
- **Engine_Table**: The table in `docs/runtime-fidelity.md` that records, for each Fidelity_Fixture, the observed result under the Stock_Engine and under the Fork_Engine in a real browser.
- **Fidelity_Class**: Exactly one of `runs`, `runs with notes` or `can't run here`, predicted for a Lesson by the Fidelity_Classifier.
- **Fidelity_Classifier**: The component in `core/fidelity.ts` that predicts the Fidelity_Class of a Lesson from its files, language, assets and the Engine_Choice, without running it.
- **Observed_Result**: The outcome of running a Fidelity_Fixture in a real browser: finished normally, finished with a failure (with the error type and message), or did not finish.
- **Sense_HAT_Emulator**: The Runner component that supplies the `sense_hat` module, an 8x8 LED matrix shown on the page, and fixed sensor readings.
- **Emulated_Values**: The fixed default sensor readings returned by the Sense_HAT_Emulator, always labelled "emulated values" in the interface.
- **Processing_Canvas**: The canvas element that the `processing` module needs, provided inside the Runner sandbox.
- **Asset_Reference**: One entry of the Lesson `assets` list, holding the asset name and the asset `url` exactly as written in the capture.
- **Archived_Asset_Copy**: A Wayback capture of an asset at its original asset URL, loadable as an image from `https://web.archive.org/web/<timestamp>im_/<asset-url>`.
- **Archived_Image_Mode**: An opt-in Runner mode, off by default, in which the Runner maps asset names to Archived_Asset_Copy URLs and loads them as images from `web.archive.org`.
- **Verify_Script**: The browser verification script `tests/e2e/verify-app.ts`.
- **Index_Completeness**: Whether the Capture_Index holds every type and page the Index_Builder was asked to crawl. Recorded in the manifest as `complete` plus the list of `missing` types or pages.
- **Capture_Cutoff**: The timestamp `20260831000000`. A capture at or after it is never eligible for the Capture_Index, because from September 2026 the live site answers HTTP 200 with a shutdown notice that holds no lesson object.
- **Image_Attempt**: One request for an asset image: `https://web.archive.org/web/<timestamp>im_/<asset-url>` with a stated timestamp (Requirement 32).
- **Identity_Check**: The comparison of the `shortCode` or `id` in a pasted capture page with the Trinket_ID of the embed it was pasted for (Requirement 35).
- **Live_Check**: A request from the visitor's browser to `https://archive.org/wayback/available?url=...` for an Embed_Reference that is not in the Capture_Index. It is the only third-party request the main page makes.
- **Live_Check_Outcome**: Exactly one of `found`, `nothing found` or `unavailable`.
- **Default_Engine**: The engine the Runner uses for a Lesson of a given type when no construct rule names the other engine.

## Requirements

### Requirement 1: Find embed references in pasted text

**User Story:** As a teacher, I want to paste a URL, an ID or a whole page of text and have every Trinket embed found, so that I do not have to pick embeds out by hand.

#### Acceptance Criteria

1. WHEN pasted text contains a URL of the form `http(s)://trinket.io/embed/<Type_Segment>/<Trinket_ID>`, THE Reference_Parser SHALL return an Embed_Reference with that Type_Segment and Trinket_ID.
2. WHEN a URL in pasted text carries a query string or a fragment after the Trinket_ID, THE Reference_Parser SHALL return the same Type_Segment and Trinket_ID as for the URL without them.
3. WHEN a URL in pasted text uses the scheme `http` or the scheme `https`, THE Reference_Parser SHALL treat both as the same embed.
4. WHEN pasted text consists of a bare Trinket_ID of exactly 10, exactly 12 or exactly 24 hexadecimal characters, THE Reference_Parser SHALL return an Embed_Reference with that Trinket_ID and an unspecified Type_Segment.
5. WHEN pasted text contains several embeds, THE Reference_Parser SHALL return one Embed_Reference per distinct Type_Segment and Trinket_ID pair, in order of first appearance.
6. WHEN the same Type_Segment and Trinket_ID pair appears more than once in pasted text, THE Reference_Parser SHALL return one Embed_Reference for that pair and record the number of occurrences.
7. WHEN pasted text contains HTML iframe markup or Markdown link syntax around an embed URL, THE Reference_Parser SHALL return the embed URL without the surrounding markup characters.
8. WHEN the Type_Segment is one of `python`, `python3`, `html`, `glowscript`, `blocks`, `pygame`, `music`, `java` or `R`, THE Reference_Parser SHALL return the Type_Segment unchanged.
9. IF the Type_Segment in an embed URL is not one of the recognized values, THEN THE Reference_Parser SHALL return the Embed_Reference with the Type_Segment marked `unrecognized` and the original segment text preserved.
10. IF pasted text contains no Embed_Reference, THEN THE Reference_Parser SHALL return an empty list.
11. IF a hexadecimal run in pasted text has a length other than 10, 12 or 24 characters or is part of a longer alphanumeric word, THEN THE Reference_Parser SHALL not return that run as a bare Trinket_ID.
12. FOR ALL arbitrary input strings, THE Reference_Parser SHALL return a result without throwing an error.
13. FOR ALL lists of valid Embed_References, formatting the list into text and parsing the text SHALL return an equivalent list (round-trip property).

### Requirement 2: Look up each reference in the capture index

**User Story:** As a teacher, I want to see right away which embeds have an archived copy, so that I know which ones can be recovered.

#### Acceptance Criteria

1. WHEN the Index_Lookup resolves an Embed_Reference, THE Index_Lookup SHALL assign exactly one Reference_Status from `recoverable`, `not captured` and `lookup unavailable`.
2. WHEN the Capture_Index contains an entry for the Trinket_ID, THE Index_Lookup SHALL assign the Reference_Status `recoverable` and return the type, the newest capture timestamp and the original URL from that entry.
3. WHEN the Capture_Index manifest and the shard for the Trinket_ID prefix both load and the shard has no entry for the Trinket_ID, THE Index_Lookup SHALL assign the Reference_Status `not captured`.
4. IF the Capture_Index manifest fails to load, THEN THE Index_Lookup SHALL assign the Reference_Status `lookup unavailable` to every Embed_Reference that needs that manifest.
5. IF the shard needed for a Trinket_ID prefix fails to load, THEN THE Index_Lookup SHALL assign the Reference_Status `lookup unavailable` to the Embed_References with that prefix and SHALL continue to resolve Embed_References whose shards loaded.
6. WHEN an Embed_Reference has an unspecified Type_Segment and the Capture_Index entry names a type, THE Index_Lookup SHALL use the type from the entry.
7. IF the Type_Segment of an Embed_Reference differs from the type in the Capture_Index entry for the same Trinket_ID, THEN THE Index_Lookup SHALL assign the Reference_Status `not captured`.
8. THE App SHALL display the Reference_Status of each Embed_Reference as text and not by colour alone.
9. THE App SHALL display for each `not captured` Embed_Reference a plain statement of what was checked (the index, and the Live_Check under Requirement 25), and SHALL not state that no archived copy exists. It SHALL say that the App found nothing to recover this embed from.
10. THE Index_Lookup SHALL not call the CDX endpoint at runtime.
11. THE Index_Lookup SHALL assign the Reference_Status `recoverable` only for an Embed_Reference whose Capture_Index entry exists, and SHALL not use `recoverable` to mean that the lesson has been retrieved or run.
12. FOR ALL Embed_References, the number of Reference_Status values assigned SHALL equal one (invariant).

### Requirement 3: Retrieve a capture through a Capture_Adapter

**User Story:** As a teacher, I want to bring an archived page into the App in the way that works for my situation, so that I can recover a lesson on static hosting with no server.

#### Acceptance Criteria

1. THE App SHALL provide the Manual_Adapter as the default Capture_Adapter.
2. WHEN a `recoverable` Embed_Reference is selected and the Manual_Adapter is active, THE App SHALL display the Wayback capture link for that Embed_Reference and an input that accepts pasted page source or a dropped file.
3. WHEN the visitor pastes page source or drops a file into the Manual_Adapter input, THE App SHALL pass the text to the Extractor.
4. WHEN a file is dropped into the Manual_Adapter input, THE App SHALL read the file as text and SHALL not render, execute or inject its content.
5. IF a dropped file is larger than 5 MB, THEN THE Manual_Adapter SHALL reject the file and report the size limit.
6. WHERE a Fetch_Proxy URL is configured, THE App SHALL offer the Proxy_Adapter in addition to the Manual_Adapter.
7. WHEN the Proxy_Adapter is used for a `recoverable` Embed_Reference, THE Proxy_Adapter SHALL request the Capture URL built from the Capture_Index entry through the Fetch_Proxy.
8. IF the Proxy_Adapter request fails or times out, THEN THE App SHALL report the failure and offer the Manual_Adapter for the same Embed_Reference.
9. WHEN a Capture URL is built, THE `wayback-url` module SHALL produce `https://web.archive.org/web/<14-digit-timestamp>id_/<original-url>` from a timestamp and an original URL, using the original URL exactly as stored in the Capture_Index, including any query string such as `?toggleCode=true`. Requesting a capture without the exact original URL returns Wayback's own "page not available" page with HTTP 404.
10. THE App SHALL provide all of its recovery features with the Manual_Adapter alone on static hosting.
11. THE Capture_Adapter interface SHALL be defined in `core/` and SHALL not depend on the DOM or on network APIs.

### Requirement 4: Extract the lesson from a capture

**User Story:** As a teacher, I want the lesson files pulled out of the archived page safely, so that my browser is not exposed to code from the archive.

#### Acceptance Criteria

1. WHEN the Extractor receives Capture text in the Capture_Page_Shape, THE Extractor SHALL locate the object that follows `trinketObject` and `=` by a string- and escape-aware scan from its first `{` to the matching `}`, parse it as JSON and return a Lesson. THE Extractor SHALL not locate the object with a pattern that ends at the next `;` or `</script>`.
2. THE Extractor SHALL return in the Lesson the files with their names and content, the lesson name, the language, the last-updated time when present and the asset names.
3. THE Extractor SHALL treat the Capture as text only and SHALL not execute, evaluate, render or inject any part of it.
4. IF the Capture text has no `trinketObject` followed by `=`, THEN THE Extractor SHALL return the Extraction_Error `no-lesson-object`, and its message SHALL say that Wayback's own "page not available" page has no lesson object and that the Capture URL must use the original URL from the Capture_Index unchanged, including its query string.
5. IF the located object is not valid JSON, or a non-whitespace character other than `{` follows `trinketObject =`, THEN THE Extractor SHALL return the Extraction_Error `malformed-json`.
6. IF the parsed JSON lacks `code` or `lang` as a string, or `name`, `lastUpdated` or `assets` has the wrong type, THEN THE Extractor SHALL return the Extraction_Error `invalid-shape` and name the failing field. A missing or null `name`, `lastUpdated` or `assets` is accepted.
7. IF the Capture text ends before the end of the `trinketObject` value, THEN THE Extractor SHALL return the Extraction_Error `truncated-input`.
8. WHEN the Extractor returns an Extraction_Error, THE App SHALL show a message that states the error kind in words and offers to try another Capture.
9. THE Extractor SHALL HTML-entity decode the `code` string first, one level, and then decide the Code_Variant: variant B when the decoded text is a JSON array (non-empty, every element with string `name` and string `content`), otherwise variant A with the decoded text as the content of one file. For lang `python` and `python3` that file is named `main.py`.
10. THE decoder SHALL decode exactly one level. A source escaped twice (`&amp;quot;`) SHALL come out with one level of entities visible. A partly escaped source SHALL decode to the characters it was meant to have, with raw characters passed through. An `&` that starts no known entity (`a & b`, `&&`, `&nbsp;`, `&amp` without a semicolon, a numeric reference out of range) SHALL be kept as written. No second decoding pass SHALL be made, because a lesson that really contains `&quot;` is written the same way once escaped.
11. WHEN the object contains JSON string escapes (quotes, backslashes, `\uXXXX`, `\/`) or lesson text containing braces, semicolons, `</script>`-like text or non-ASCII characters, THE Extractor SHALL return file content identical to the original characters.
12. THE Extractor SHALL return one asset name for each entry of `assets` and SHALL not fetch any asset.
13. FOR ALL arbitrary input strings, THE Extractor SHALL return either a Lesson or an Extraction_Error and SHALL not throw an error.
14. FOR ALL valid Lessons of either Code_Variant, writing the Lesson in the Capture_Page_Shape (object unescaped in a script, followed by other assignments) and then extracting SHALL return a Lesson equal to the original (round-trip property).
15. FOR ALL valid Capture texts cut at an arbitrary position before the end of the object, THE Extractor SHALL return an Extraction_Error.

### Requirement 5: Run a lesson in the browser

**User Story:** As a student or teacher, I want to read, edit and run the recovered code, so that the lesson works again.

#### Acceptance Criteria

1. WHEN a Lesson is loaded into the Runner, THE Runner SHALL show each file in a code editor with the file name.
2. WHEN the visitor activates the Run control, THE Runner SHALL execute the main file of the Lesson in Skulpt and show standard output as text in the output pane.
3. WHILE a program is running, THE Runner SHALL show a Stop control and SHALL show the running state as text.
4. WHEN the visitor activates the Stop control, THE Runner SHALL terminate the running program within 2 seconds and show that the program was stopped.
5. WHEN a program calls `input()`, THE Runner SHALL prompt the visitor in the page and pass the entered text to the program.
6. WHEN a program uses the `turtle` module, THE Runner SHALL draw to a canvas shown next to the output pane.
7. IF a program raises an error, THEN THE Runner SHALL show the error type, the message and the file name and line number of the failing line in the output pane.
8. WHEN an error is shown with a line number, THE Runner SHALL move the editor focus to that line and mark it.
9. WHEN the visitor edits code and activates Run again, THE Runner SHALL run the edited code and clear the previous output.
10. THE Runner SHALL run Lesson code only inside Skulpt and inside a sandboxed iframe hosted by `runner.html`.
11. THE Runner SHALL load Skulpt from `app/public/vendor/skulpt/` and SHALL not depend on a CDN at runtime.
12. THE Runner SHALL provide every control with a keyboard shortcut or a focusable control reachable by the Tab key.

### Requirement 6: Report fidelity honestly per lesson

**User Story:** As a teacher, I want to know whether a recovered lesson is likely to behave as the original did, so that I do not hand students a broken or misleading exercise.

#### Acceptance Criteria

1. WHEN a Lesson is extracted, THE App SHALL display a Fidelity_Note for that Lesson.
2. WHEN the Lesson language is `python`, THE App SHALL state that the type ran in the browser on Skulpt originally and that fidelity for this Lesson is not verified until it is run.
3. WHEN the Lesson language is `python3`, THE App SHALL state that the type originally ran on a server and that its fidelity in the browser runtime is unknown.
4. WHEN the Lesson language or Type_Segment is not `python` or `python3`, THE App SHALL state that the Runner does not support that type, SHALL show the extracted files as read-only text and SHALL not offer the Run control.
5. WHEN a Lesson imports a module that Skulpt 1.2.0 does not provide, THE Runner SHALL name the missing module in the Fidelity_Note before and after the program is run.
6. IF a Lesson run ends with an import error for a module, THEN THE Runner SHALL state that the failure comes from the browser runtime and not necessarily from the original lesson.
7. THE App SHALL not display the words "recovered", "revived" or "restored" for a Lesson that has not been extracted successfully.
8. THE App SHALL not display a claim that output matches the original Trinket output.
9. THE App SHALL describe the CPython match measured for one Lesson only in documentation, as a single measurement and not as a guarantee.
10. WHEN a Lesson has N > 0 assets, THE App SHALL state in the Fidelity_Note that N assets were hosted by Trinket and are not recovered, and SHALL list their names. THE App SHALL not request the asset URLs.
11. WHEN a Lesson imports `sense_hat`, THE Runner SHALL classify it as a module Skulpt 1.2.0 does not provide and SHALL state that Trinket ran it on a Sense HAT emulator the Runner does not have.

### Requirement 7: Produce a server-free replacement

**User Story:** As a teacher, I want a link or iframe to paste where the dead embed was, so that my page works again without any server or account.

#### Acceptance Criteria

1. WHEN a Lesson has been extracted, THE Fragment_Codec SHALL encode the Lesson files into a URL-safe string and THE App SHALL build a Replacement_URL whose fragment holds that string.
2. WHEN the Runner opens a Replacement_URL, THE Runner SHALL decode the fragment and load the Lesson files into the editor without any network request for lesson data.
3. THE App SHALL provide a Replacement_Snippet for each Replacement_URL, and the Replacement_Snippet SHALL contain a title attribute naming the Lesson.
4. WHEN the visitor activates the copy control for a Replacement_URL or a Replacement_Snippet, THE App SHALL place the text on the clipboard and show a confirmation as text.
5. WHERE the clipboard write is not available, THE App SHALL show the text selected in a field so that the visitor can copy it by hand.
6. THE Fragment_Codec SHALL use a single compression and encoding scheme recorded in `docs/`.
7. THE Fragment_Codec SHALL produce output that contains only URL-safe characters.
8. WHEN the encoded fragment length exceeds the Fragment_Limit, THE App SHALL report the encoded length and the Fragment_Limit and SHALL not offer that Replacement_URL as a working replacement.
9. WHEN the encoded fragment length is within the Fragment_Limit, THE App SHALL display the encoded length and the Fragment_Limit.
10. IF the Runner receives a fragment that cannot be decoded, THEN THE Runner SHALL show an error stating that the link is damaged and SHALL not run any code.
11. FOR ALL Unicode strings, decoding the Fragment_Codec output of the string SHALL return the original string exactly (round-trip property).
12. FOR ALL arbitrary input strings, THE Fragment_Codec SHALL encode without throwing an error.
13. FOR ALL arbitrary strings given to the decoder, THE Fragment_Codec SHALL return either text or a typed error and SHALL not throw an error.

### Requirement 8: Show provenance

**User Story:** As a teacher, I want to see where a recovered lesson came from, so that I credit the original author and know how old the copy is.

#### Acceptance Criteria

1. WHEN a Lesson is displayed, THE Provenance_Panel SHALL show the capture date derived from the 14-digit capture timestamp.
2. WHEN a Lesson is displayed, THE Provenance_Panel SHALL show a link to the Capture on web.archive.org.
3. WHEN a Lesson is displayed, THE Provenance_Panel SHALL show the statement "archived copy by its original author".
4. WHEN the Lesson has a last-updated time, THE Provenance_Panel SHALL show that time.
5. WHEN a Replacement_URL is opened in the Runner, THE Runner SHALL show the statement "archived copy by its original author" and a link to the Wayback capture.
6. THE Fragment_Codec SHALL include the capture timestamp and the original URL in the encoded payload so that the Runner can show them on its own.
7. IF the capture timestamp is not a valid 14-digit date, THEN THE Provenance_Panel SHALL show the text "capture date unknown" and SHALL still show the link.

### Requirement 9: Process a whole page in batch

**User Story:** As a teacher or course maintainer, I want to process every embed on a page at once and download the outcome, so that I can repair a whole page in one pass.

#### Acceptance Criteria

1. WHEN pasted text contains more than one Embed_Reference, THE App SHALL list every Embed_Reference with its Reference_Status.
2. WHEN all Embed_References in a paste have been processed, THE Batch_Report SHALL show a summary of the form "R of T read from a capture (a runs here, b runs with notes, c can't run here)" (Requirement 34.2 replaced the earlier form "X of Y revived"), where T is the number of distinct Embed_References and R is the number whose Lesson was extracted successfully.
3. THE Batch_Report SHALL list, for each Embed_Reference, the Type_Segment, the Trinket_ID, the occurrence count, the Reference_Status, the extraction outcome and the Replacement_URL when one exists.
4. WHEN the visitor activates the download control, THE App SHALL save the Batch_Report as a file in JSON format.
5. WHILE some Embed_References in a batch have no Capture pasted, THE App SHALL show those Embed_References as awaiting a capture and SHALL keep the other Embed_References usable.
6. IF the extraction for one Embed_Reference fails, THEN THE App SHALL show the Extraction_Error for that Embed_Reference and SHALL continue to process the other Embed_References.
7. THE Batch_Report SHALL not contain Lesson file content.
8. FOR ALL batches, the counts of `recoverable`, `not captured` and `lookup unavailable` Embed_References SHALL sum to Y (invariant).
9. FOR ALL batches, X SHALL be less than or equal to the number of `recoverable` Embed_References (invariant).
10. FOR ALL Batch_Reports, serializing the report to JSON and parsing it SHALL return an equivalent report (round-trip property).

### Requirement 10: Build the capture index

**User Story:** As the maintainer, I want to build the capture index from the Wayback CDX API, so that the App can tell visitors which embeds are captured without calling the API at runtime.

#### Acceptance Criteria

Requirement 24 replaces criteria 1, 2 and 5 below where they differ: the query adds the media-type filter, the cutoff and reverse order, each entry also holds the HTTP status, and the kept capture is the newest eligible one below the Capture_Cutoff.

1. WHEN the maintainer runs `npm run build:index`, THE Index_Builder SHALL query the CDX endpoint with `url=trinket.io/embed/python/`, `matchType=prefix`, `filter=statuscode:200`, `collapse=urlkey` and `fl=original,timestamp`, and SHALL request successive values of the `page` parameter until a page returns no rows.
2. THE Index_Builder SHALL write, for each Trinket_ID, an entry with the ID, the type, the newest capture timestamp and the original URL.
3. THE Index_Builder SHALL write the entries to `app/public/index/` as one manifest file and one shard file per Trinket_ID prefix.
4. THE Index_Builder SHALL not write lesson content to the Capture_Index.
5. WHEN the CDX rows contain several captures for one Trinket_ID, THE Index_Builder SHALL keep the capture with the newest timestamp.
6. IF a CDX row has a malformed original URL or a timestamp that is not 14 digits, THEN THE Index_Builder SHALL skip the row and record the skipped count in the build log.
7. THE Index_Builder SHALL write the manifest with the list of shard prefixes, the entry count, and the build date.
8. THE Index_Builder SHALL produce byte-identical output for identical CDX input.
9. FOR ALL sets of CDX rows, every entry written to the shards SHALL be found by the Index_Lookup using the entry's own Trinket_ID (round-trip property).
10. THE Capture_Index format SHALL be recorded in `docs/`.

### Requirement 11: Treat the Internet Archive politely

**User Story:** As the maintainer, I want the build script and the proxy to behave as a considerate client of the Internet Archive, so that the project does not harm a free public service.

#### Acceptance Criteria

1. THE IA_Client SHALL send a `User-Agent` header that names the project and holds no personal detail, and SHALL add the contact URL read from the Config when the Config has one.
2. IF the Config has no contact URL, THEN THE IA_Client SHALL still send the project-only `User-Agent` and SHALL not invent a contact URL. (Revised from stopping before any request: the maintainer asked for a User-Agent that names the project and no personal details, and no contact URL exists yet.)
3. THE IA_Client SHALL have at most 2 requests in flight at any time.
4. IF a request returns HTTP status 502, 503 or 504, THEN THE IA_Client SHALL retry the request after an exponentially increasing delay, up to a fixed maximum number of retries.
5. IF the retry maximum is reached, THEN THE IA_Client SHALL report the failing URL and the last status and SHALL not retry again.
6. THE IA_Client SHALL set a request timeout of at least 120 seconds for CDX requests.
7. WHEN the IA_Client receives a successful response, THE IA_Client SHALL write the response to the disk cache under `scripts/.cache/` keyed by the request URL.
8. WHEN the IA_Client is asked for a URL that is already in the disk cache, THE IA_Client SHALL return the cached response and SHALL not send a request.
9. THE Fetch_Proxy SHALL send the same `User-Agent` header and SHALL apply the same limit of 2 requests in flight and the same retry rules for 502, 503 and 504 (502 added after the index crawl met one).
10. THE repository SHALL list `scripts/.cache/` in `.gitignore`.

### Requirement 12: Restrict the fetch proxy

**User Story:** As the maintainer, I want the proxy to fetch only archived Trinket embed pages, so that it cannot be used as an open relay.

#### Acceptance Criteria

1. THE Allow_List SHALL accept only URLs of the form `https://web.archive.org/web/<14-digit-timestamp>id_/https://trinket.io/embed/...`.
2. IF a requested URL has a host other than `web.archive.org`, THEN THE Fetch_Proxy SHALL reject the request with HTTP status 403 and SHALL not fetch the URL.
3. IF a requested URL has a path shape other than the accepted form, including a timestamp that is not 14 digits, a missing `id_` flag, or an inner URL whose host is not `trinket.io`, THEN THE Fetch_Proxy SHALL reject the request with HTTP status 403.
4. IF a requested URL uses a scheme other than `https`, or contains credentials, or a port, THEN THE Fetch_Proxy SHALL reject the request with HTTP status 403.
5. IF the upstream response is a redirect to a URL that the Allow_List does not accept, THEN THE Fetch_Proxy SHALL not follow the redirect and SHALL return HTTP status 502.
6. WHEN the Fetch_Proxy returns a response, THE Fetch_Proxy SHALL include CORS headers.
7. THE Allow_List SHALL use the URL validation implemented in `core/wayback-url`.
8. THE Fetch_Proxy SHALL accept only the HTTP methods GET and OPTIONS and SHALL answer other methods with HTTP status 405.
9. FOR ALL URLs built by the `wayback-url` module from a valid timestamp and an original URL on `trinket.io/embed/`, THE Allow_List SHALL accept the URL.
10. FOR ALL arbitrary strings, THE Allow_List SHALL return accept or reject and SHALL not throw an error.

### Requirement 13: Accessibility and theme

**User Story:** As a visitor using a keyboard, a screen reader or reduced motion, I want a usable interface with a haunted look that does not get in the way, so that I can recover my lesson easily.

#### Acceptance Criteria

1. THE App SHALL make every interactive control reachable and operable by keyboard alone.
2. THE App SHALL show a visible focus indicator on every focused control.
3. THE App SHALL use text and background colours with a contrast ratio of at least 4.5:1 for body text and at least 3:1 for large text and control boundaries.
4. WHILE the visitor's system setting `prefers-reduced-motion` is `reduce`, THE App SHALL show no animation or motion effects.
5. THE App SHALL confine decorative atmosphere to the header and to empty and failure states, and SHALL use plain styling in the paste area, the results list, the Runner and the Provenance_Panel.
6. WHEN a Reference_Status, an extraction result or a run state changes, THE App SHALL announce the change to assistive technology through a live region.
7. THE App SHALL give every form control and every icon-only control an accessible name.
8. THE App SHALL show each failure state with the cause and the next action the visitor can take.
9. THE App SHALL render archived data only with text assignment and SHALL not use `innerHTML` with archived data.

### Requirement 14: Keep third-party lesson code out of the repository

**User Story:** As the maintainer, I want the repository to hold no one else's lesson code, so that the project respects the authors and its hard rules.

#### Acceptance Criteria

1. THE repository SHALL contain test fixtures that are lessons written for this project and wrapped in the `trinketObject` page shape.
2. THE Capture_Index SHALL hold only the Trinket_ID, type, newest capture timestamp and original URL for each entry.
3. WHEN the App recovers a Lesson, THE App SHALL fetch the lesson content at the visitor's request and SHALL not store it on any server.
4. THE App SHALL keep recovered lesson content only in the visitor's browser session and in Replacement_URLs the visitor chooses to share.
5. THE repository SHALL contain a test that fails when a file under `tests/fixtures/` or `app/public/index/` contains a `trinketObject` that is not marked as a project-original fixture.
6. THE repository SHALL contain an MIT licence file.

### Requirement 15: Build, test and deploy

**User Story:** As the maintainer, I want the repository to build, test and deploy as a static site, so that the entry is reproducible.

#### Acceptance Criteria

1. THE repository SHALL provide the scripts `dev`, `build`, `test`, `typecheck`, `build:index` and `test:e2e` in `package.json`.
2. WHEN `npm run build` runs, THE build SHALL type-check the code in strict mode and write a static site to `dist/`.
3. WHEN `npm test` runs, THE test runner SHALL run all unit tests and all fast-check property tests once and exit.
4. THE repository SHALL provide one browser test that pastes an embed reference, supplies a fixture Capture, runs the Lesson and shows the Replacement_URL.
5. THE repository SHALL provide a GitHub Actions workflow that runs `npm test` and a workflow that deploys `dist/` to GitHub Pages.
6. THE App SHALL send no network request to analytics, tracking or language-model services.
7. THE App SHALL require no account and no sign-in.

### Requirement 16: Choose the Skulpt engine from measurement

**User Story:** As the maintainer, I want the engine choice to follow a recorded browser experiment, so that the Runner uses the engine that runs the most lessons and no claim rests on preference.

Measured background: a check outside the repository ran seven real recovered `python` lessons on the Stock_Engine in headless Chromium. Two finished with a turtle canvas. One drew and then failed with `ValueError: bad color sequence` and ran to the end on Trinket's own Skulpt fork. One failed with `TypeError: addshape() takes 1 positional argument but 2 were given`. One failed with `Processing module: Canvas element not specified`. Two failed with `ImportError: No module named sense_hat`. The Fork_Engine accepted `addshape(name, image)` and rejected a non-ASCII string literal with `SyntaxError: invalid string (possibly contains a unicode character)`.

#### Acceptance Criteria

1. THE repository SHALL contain one Fidelity_Fixture for each of these constructs: a turtle colour argument form that the Fork_Engine accepts and the Stock_Engine rejects (the form found by experiment and recorded in `docs/runtime-fidelity.md`), `addshape` called with an image argument, turtle `onclick` and `onkey` handlers, a `processing` sketch with `setup`, `draw` and mouse handlers, a printed string containing an emoji under Python 2 semantics, and basic `sense_hat` calls (`SenseHat()`, `clear()`, `get_temperature_from_pressure()` and an LED matrix call).
2. WHEN the engine comparison is run, THE Verify_Script SHALL run every Fidelity_Fixture under the Stock_Engine and under the Fork_Engine in a real browser and SHALL record one Observed_Result for each fixture and engine pair.
3. THE Engine_Table SHALL list, for every Fidelity_Fixture and engine pair, the Observed_Result with the error type and message when a failure occurred, the engine version and the date of the run.
4. THE Engine_Choice SHALL follow the Engine_Table, and `docs/runtime-fidelity.md` SHALL state for each Fidelity_Fixture which engine the Runner uses and cite the Engine_Table row that supports the choice.
5. IF the Fork_Engine fails a Fidelity_Fixture that the Stock_Engine runs, THEN THE Engine_Choice SHALL keep the Stock_Engine for the construct in that fixture or SHALL record the regression in `docs/runtime-fidelity.md` with the reason the Fork_Engine is still used.
6. WHERE the Fork_Engine is adopted for any construct, THE repository SHALL vendor the Fork_Engine files under `app/public/vendor/` with its licence text, its source repository and its source revision recorded in `THIRD_PARTY_NOTICES.md` in the same form as for the Stock_Engine.
7. WHERE the Fork_Engine is adopted for any construct, THE Runner SHALL keep multi-file imports between Lesson files, `open()` of Lesson files, `input()` prompting, the Stop control, execution inside the sandboxed iframe, and the absence of third-party requests by default, each behaving as specified in Requirements 5 and 15.
8. WHERE both engines are shipped, THE Runner SHALL select the engine per Lesson from the Engine_Choice and SHALL show the name and version of the selected engine in the Fidelity_Note.
9. WHERE the Fork_Engine is adopted, THE Verify_Script SHALL run a fixture for each behaviour listed in criterion 7 under the Fork_Engine and SHALL report each as passed or failed.
10. THE App SHALL describe the measured counts above (2 of 7 finished, and the five failures) only in documentation, as one outside check on seven lessons, and SHALL not present them as a rate for all lessons.

### Requirement 17: Emulate the Sense HAT

**User Story:** As a teacher with a lesson written for the Trinket Sense HAT emulator, I want the lesson to run with a visible LED matrix, so that I can see what the code does.

#### Acceptance Criteria

1. WHEN a Lesson imports `sense_hat` and the Engine_Choice for that Lesson provides the `sense_hat` module, THE Runner SHALL load the Sense_HAT_Emulator for the run.
2. WHILE a Lesson that uses the Sense_HAT_Emulator is running or has run, THE Runner SHALL show an 8x8 LED matrix on the page next to the output pane, with each of the 64 cells showing its current colour.
3. THE Sense_HAT_Emulator SHALL support `SenseHat()`, `clear()`, `set_pixel`, `get_pixel`, `set_pixels`, `get_pixels`, `show_message`, `show_letter`, `get_temperature`, `get_temperature_from_pressure`, `get_humidity` and `get_pressure`, and SHALL record the exact list in `docs/runtime-fidelity.md`.
4. THE Sense_HAT_Emulator SHALL return the same fixed Emulated_Values for the same sensor call in every run.
5. WHEN the Sense_HAT_Emulator returns a sensor reading or the LED matrix is shown, THE Runner SHALL label the reading and the matrix "emulated values" in text.
6. WHEN a Lesson calls a Sense HAT function that the Sense_HAT_Emulator does not support, THE Runner SHALL name that function in the output pane and in the per-lesson fidelity report and SHALL not return an invented value.
7. WHEN the fidelity report is shown for a Lesson that imports `sense_hat`, THE App SHALL list every unsupported Sense HAT call found in the Lesson source before the run and every unsupported call reached during the run.
8. IF no engine in the Engine_Choice provides the `sense_hat` module, THEN THE App SHALL classify a Lesson that imports `sense_hat` as `can't run here` and SHALL state that the emulator is not available, as already required by Requirement 6.11.
9. THE Sense_HAT_Emulator SHALL render the LED matrix using text assignment and DOM property assignment and SHALL not use `innerHTML`.
10. FOR ALL colour triples of three integers from 0 to 255 passed to `set_pixel`, `get_pixel` for the same cell SHALL return the same triple (round-trip property).

### Requirement 18: Run or classify Processing sketches

**User Story:** As a teacher with a Processing lesson, I want it to run, or to be told precisely why it cannot, so that I do not wait on a blank page.

Measured background: one real lesson using the `processing` module failed on the Stock_Engine with `Processing module: Canvas element not specified`.

#### Acceptance Criteria

1. WHEN a Lesson imports `processing` and the Engine_Choice for that Lesson provides the `processing` module, THE Runner SHALL create the Processing_Canvas inside the Runner sandbox before the program starts and pass it to the module.
2. WHEN a Processing sketch calls `size`, `frameRate`, `run`, or defines `setup`, `draw` and mouse handler functions, THE Runner SHALL run the sketch on the Processing_Canvas.
3. WHEN the visitor activates the Stop control during a Processing sketch, THE Runner SHALL stop the draw loop within 2 seconds.
4. IF the Processing_Canvas cannot be provided in the sandbox, THEN THE App SHALL classify a Lesson that imports `processing` as `can't run here` and SHALL show a message naming the `processing` module and stating the cause measured in the Engine_Table.
5. IF no engine in the Engine_Choice provides the `processing` module, THEN THE App SHALL classify a Lesson that imports `processing` as `can't run here` and SHALL name the module in the message.
6. THE Engine_Table SHALL contain the Observed_Result of the `processing` Fidelity_Fixture under each engine.

### Requirement 19: Offer archived image assets on opt-in

**User Story:** As a teacher whose lesson used uploaded images, I want to see which images have an archived copy and choose to load them, so that I decide when my browser contacts the Internet Archive.

Measured background: a real lesson registered turtle shapes from 21 PNG assets, and another used 3 PNG assets. Some of these assets are captured by the Wayback Machine at their original asset URL, and an image element can load such a capture cross-origin without CORS headers.

#### Acceptance Criteria

1. THE Extractor SHALL return for each entry of `assets` the asset name and the asset `url` as written in the capture, and SHALL not fetch any asset.
2. WHEN a Lesson has Asset_References, THE App SHALL show for each Asset_Reference its name and whether an Archived_Asset_Copy is available, using one of the texts "archived copy available", "no archived copy found" or "availability unknown".
3. THE App SHALL determine availability only from data already in the Capture_Index and SHALL not request any asset URL or Wayback URL to determine availability unless Archived_Image_Mode is on.
4. THE Runner SHALL start with Archived_Image_Mode off.
5. WHEN the visitor activates the control labelled "load archived images from web.archive.org", THE Runner SHALL turn Archived_Image_Mode on for the current Lesson.
6. WHILE Archived_Image_Mode is on, THE Runner SHALL map each asset name used by the Lesson to `https://web.archive.org/web/<timestamp>im_/<asset-url>` and SHALL load it as an image.
7. WHILE Archived_Image_Mode is off, THE Runner SHALL send no request to `web.archive.org` or to any asset URL, and SHALL run the Lesson with the asset unavailable.
8. WHILE Archived_Image_Mode is on, IF an image fails to load, THEN THE Runner SHALL name the asset in the output pane and SHALL continue the program.
9. THE Replacement_URL SHALL record whether Archived_Image_Mode was chosen, and WHEN the Runner opens a Replacement_URL that records the choice, THE Runner SHALL show the mode as on, show the control to turn it off, and not load any image before the Runner has shown that state.
10. WHERE Archived_Image_Mode is on, THE Runner page SHALL allow `img-src` for `web.archive.org` only, and SHALL allow no other new image source.
11. IF the Content Security Policy cannot be limited to `web.archive.org` for Archived_Image_Mode alone, THEN THE App SHALL state the trade-off in `docs/runtime-fidelity.md` and in the control's description text.
12. WHEN Archived_Image_Mode is on, THE Fragment_Codec output for the Lesson, including the asset URLs and the mode flag, SHALL be checked against the Fragment_Limit as stated in Requirement 7.8.
13. IF the asset URLs make the encoded fragment exceed the Fragment_Limit, THEN THE App SHALL report the encoded length and the Fragment_Limit and SHALL offer the Replacement_URL without asset URLs and with the mode off.
14. WHEN the Fidelity_Note lists assets, THE Fidelity_Note SHALL state whether Archived_Image_Mode is on, and SHALL keep the statement from Requirement 6.10 that assets hosted by Trinket are not recovered.
15. FOR ALL Lessons with Asset_References, encoding then decoding the Lesson with the Fragment_Codec SHALL return the same asset names and asset URLs and the same mode flag (round-trip property).
16. This requirement replaces the Extractor name-only behaviour of Requirement 4.12 and the no-request statement of Requirement 6.10 only as stated in criteria 1 and 7. All other parts of Requirements 4.12 and 6.10 remain in force.

### Requirement 20: Predict the fidelity class and check it against the browser

**User Story:** As a teacher, I want the predicted fidelity before I run a lesson to match what really happens, so that I can trust the label.

#### Acceptance Criteria

1. WHEN a Lesson is extracted, THE Fidelity_Classifier SHALL assign exactly one Fidelity_Class to the Lesson.
2. WHEN the Engine_Choice runs the Lesson with no unsupported construct and no assets, THE Fidelity_Classifier SHALL assign `runs`.
3. WHEN the Lesson has assets, or uses an emulated module (`sense_hat`), or contains a construct recorded in `docs/runtime-fidelity.md` as running with a difference, THE Fidelity_Classifier SHALL assign `runs with notes` and SHALL list each note.
4. WHEN the Lesson imports a module or uses a construct that no engine in the Engine_Choice runs, THE Fidelity_Classifier SHALL assign `can't run here` and SHALL name the module or construct.
5. WHEN the Lesson contains a non-ASCII string literal and the selected engine is recorded in the Engine_Table as rejecting it, THE Fidelity_Classifier SHALL assign `can't run here` and SHALL name the construct.
6. WHEN the Lesson language is `python3`, THE Fidelity_Classifier SHALL assign at most `runs with notes` and the note SHALL state that fidelity is unknown, as required by Requirement 6.3.
7. THE repository SHALL contain a test that, for every Fidelity_Fixture, compares the Fidelity_Class predicted by the Fidelity_Classifier with the Observed_Result recorded by the Verify_Script, and fails when they disagree.
8. THE agreement test SHALL treat a predicted `runs` or `runs with notes` as agreeing only with an Observed_Result of finished normally, and a predicted `can't run here` as agreeing only with an Observed_Result of finished with a failure.
9. IF the Observed_Result for a Fidelity_Fixture is not available, THEN THE agreement test SHALL fail for that fixture and not skip it.
10. FOR ALL arbitrary Lesson source strings, THE Fidelity_Classifier SHALL return exactly one Fidelity_Class and SHALL not throw an error.
11. FOR ALL Lessons, THE Fidelity_Classifier SHALL return the same Fidelity_Class and notes when called twice with the same input (idempotence property).

### Requirement 21: Report verification results honestly

**User Story:** As a judge or maintainer, I want the browser verification to report exactly what ran and what failed, so that no claim of recovery rests on anything unrun.

#### Acceptance Criteria

1. THE Verify_Script SHALL cover each Fidelity_Fixture from Requirement 16 in a real browser.
2. WHEN the Verify_Script finishes, THE Verify_Script SHALL print and write a report that lists, for each fixture and engine, the Observed_Result, the error type and message for each failure, and the Fidelity_Class predicted by the Fidelity_Classifier.
3. THE Verify_Script report SHALL include the count of fixtures that finished normally, the count that finished with a failure and the count that did not finish, and the three counts SHALL sum to the number of fixtures run.
4. IF a Fidelity_Fixture fails to run, THEN THE Verify_Script SHALL include it in the report with its failure and SHALL continue with the remaining fixtures.
5. IF any Fidelity_Fixture is not run, THEN THE Verify_Script SHALL list it as not run and SHALL exit with a non-zero status.
6. WHEN a Lesson is classified `can't run here`, THE App SHALL show the Fidelity_Class, the named cause, and the extracted files as read-only text, and SHALL not use the words "recovered", "revived" or "restored" for that Lesson's run.
7. THE App SHALL not state or imply that any Lesson runs correctly on the basis of a Fidelity_Fixture result, and SHALL state that fixture results describe the fixtures only.
8. THE Verify_Script report SHALL not contain code or text from any real Trinket lesson.

### Requirement 22: Choose the default engine per lesson type from measurement

**User Story:** As the maintainer, I want the default engine for `python` lessons to be the one measured to run the most lesson shapes, so that a lesson is not sent to an engine that rejects forms the static scan cannot see.

Measured background: an outside re-check ran seven real lessons through the built Runner. One turtle lesson with a sibling module stopped with `ValueError: bad color sequence`. It passed three integers in 0 to 255 to `screen.bgcolor` and `color` without `colormode()`, some of those calls in the sibling module, and one through a tuple variable (`c = (r, g, b); t.color(c)`). The line-based construct scan did not see these forms, so the Stock_Engine was chosen.

#### Acceptance Criteria

1. THE Fidelity_Fixtures SHALL include original lessons for: three integers passed to `color` and `bgcolor` through variables in a sibling module, a tuple variable passed to `color`, and a `processing` sketch that calls `loadImage` for an asset.
2. A Fidelity_Fixture MAY consist of several Lesson files.
3. Every Fidelity_Fixture SHALL state the exact text it must print, and a run SHALL count as `finished normally` only when it ended without an error and printed that text. A run that ends without an error and prints other text SHALL be recorded as a failure with the error type `OutputMismatch`.
4. WHEN the engine comparison is run, THE Verify_Script SHALL run every Fidelity_Fixture through the built Runner with the engine forced to the Stock_Engine and to the Fork_Engine, and SHALL record in `docs/runtime-fidelity.md` the forced results and the result under the old default (stock unless the scan names a fork-only construct) and under the current rule, with the counts.
5. THE Engine_Choice for type `python` SHALL default to the Fork_Engine, because those lessons were written for Trinket's engine and the comparison supports it, and SHALL use the Stock_Engine for a construct only where a row shows the Fork_Engine failing a fixture the Stock_Engine runs (including by printing other text), citing that row.
6. THE Engine_Choice for type `python3` SHALL stay on the Stock_Engine, and `docs/runtime-fidelity.md` SHALL say that no `python3` fixture was measured.
7. WHEN a Lesson uses constructs that need different engines, THE Engine_Choice SHALL use the default for the type, and `docs/runtime-fidelity.md` SHALL say that combination was not measured.

### Requirement 23: Give the processing and image modules the opted-in archived images

**User Story:** As a teacher whose Processing sketch loads uploaded images, I want the opt-in archived images to reach `loadImage`, and a clear message when I have not opted in.

#### Acceptance Criteria

1. WHILE Archived_Image_Mode is on, THE Runner SHALL give `loadImage` of the `processing` module and the Skulpt `image` module the archived image URL for each Asset_Reference the Lesson names, and SHALL send the request to `web.archive.org` only.
2. WHILE Archived_Image_Mode is off, THE Runner SHALL send no request for an asset, and WHEN a run ends in an error and the Lesson uses Asset_References, THE Runner SHALL add to the output the statement "This lesson needs N images that Trinket hosted" with the count, and SHALL name the "load archived images from web.archive.org" control.
3. WHILE Archived_Image_Mode is on, IF a run ends in an error and an image the Lesson uses did not load, THE Runner SHALL name that image in the output.
4. WHEN a Lesson has a Lesson file that imports `main` and `main.py` imports that file, THE Fidelity_Note SHALL say that a module imports main, that this circular import also fails in standard Python when a name is used before it is defined (it does not fail in every shape: checked with CPython on three shapes, recorded in `docs/runtime-fidelity.md`), and that nothing shows the Lesson ever ran as written. THE Runner SHALL not special-case the import, and SHALL still offer Run.

### Requirement 24: Ship the real capture index and say when it is partial

**User Story:** As a teacher, I want an embed that has a Wayback capture to be reported as recoverable, and I want the App to say when its index is incomplete.

#### Acceptance Criteria

1. THE repository SHALL contain the Capture_Index built by `npm run build:index` under `app/public/index/`, and each entry SHALL hold only the Trinket_ID, the type, the capture timestamp, the exact original URL including its query string, and the HTTP status.
2. THE Index_Builder SHALL query each recognized Type_Segment with `matchType=prefix`, `filter=statuscode:200`, `filter=mimetype:text/html`, `to=20260830235959`, `collapse=urlkey` and `sort=reverse`, one request at a time, so that each URL key returns its newest eligible capture.
3. THE Index_Builder SHALL keep for each Trinket_ID the capture with HTTP status 200 and media type `text/html` and the greatest timestamp below the Capture_Cutoff. A capture at or after the Capture_Cutoff SHALL never be kept, and an ID with no eligible capture SHALL not be written.
4. THE Index_Builder SHALL cache each raw CDX page under `scripts/.cache/` and SHALL resume from the cache on a re-run without repeating a cached request.
5. THE Index_Builder SHALL send a `User-Agent` that names this project and no personal detail, and SHALL retry HTTP 503 and 504 with exponential backoff and a long retry cap.
6. THE Index_Builder SHALL stop trying after a configurable total time (default 25 minutes), SHALL write what completed, and SHALL write into the manifest `complete: false` and the exact `missing` list of types and pages. WHEN every page of every type completed, THE manifest SHALL hold `complete: true` and an empty `missing` list.
7. THE manifest SHALL record the entry count per type, and `docs/index-build.md` SHALL record the totals per type, the number of rows skipped by reason, and the rule in criterion 3.
8. WHEN the manifest says `complete: false`, THE App SHALL show a notice that the index is partial and name what is missing.
9. FOR ALL sets of CDX rows, every entry written SHALL be found by the Index_Lookup using its own Trinket_ID, SHALL have a timestamp below the Capture_Cutoff, and SHALL be the greatest eligible timestamp among the rows for that ID (property).

### Requirement 25: Check the archive live for an embed that is not in the index

**User Story:** As a teacher, I want an embed missing from the shipped index to be checked against the archive, and I want the App to say what that check does and does not show.

#### Acceptance Criteria

1. WHEN an Embed_Reference has a recognized or unspecified type and the Index_Lookup returns `not captured` because the Trinket_ID is not in the loaded shard, THE App SHALL send a Live_Check for it to `https://archive.org/wayback/available` and to no other host.
2. THE App SHALL treat a response as `found` only when it reports an available snapshot with status 200, a 14-digit timestamp below the Capture_Cutoff, and an original URL that is a valid trinket embed URL with the same ID. A response with `error`, an HTTP failure, a timeout or a malformed body SHALL be `unavailable`. An empty `archived_snapshots` without `error` SHALL be `nothing found`.
3. WHEN the Live_Check_Outcome is `found`, THE App SHALL mark the reference `recoverable` and SHALL say that it was found by live check and is not in the shipped index.
4. WHEN the Live_Check_Outcome is `nothing found`, THE App SHALL keep the status `not captured` and SHALL say that the reference is not in the App's index, that the live check found nothing, that the live check misses captures whose original URL had a query string, and that this is not proof that no capture exists.
5. WHEN the Live_Check_Outcome is `unavailable`, THE App SHALL assign `lookup unavailable` and say that the reference is not in the index and that the live check could not be completed.
6. THE App SHALL not send a Live_Check for a reference that is `recoverable` from the index, for a type conflict with an indexed entry, or for an unrecognized type.
7. THE App SHALL state beside the paste box that the live check is the only third-party request the page makes, and the `connect-src` of the page SHALL list `https://archive.org` for it and no other new host.
8. THE App SHALL limit the Live_Check to 100 references per paste, 4 in flight, 10 seconds each, and SHALL report a reference beyond the limit as `lookup unavailable` with that reason.

### Requirement 26: Report each embed's own state, and no rate for embeds in general

#### Acceptance Criteria

1. THE page SHALL state for each embed what was found for that embed (its Reference_Status and the note under it). IT SHALL NOT state or imply how many dead embeds in general are recoverable, on the first screen or anywhere else on the page.
2. THE 60 / 41 / 9 observation of the Context MAY stay in `README.md` in its measured section and in `docs/submission.md`, each time as one observation with its scope (60 sampled, 41 answered, 9 usable; the 41 are not a random sample). IT SHALL NOT appear on the first screen and no test SHALL require it there. `README.md` SHALL NOT give 22 % without the 60, 41 and 9.
3. THE steering file `product.md`, this document and the README template SHALL carry no sentence that says most embeds are or aren't recoverable.

### Requirement 27: Extend the fetch proxy and the browser verification

#### Acceptance Criteria

1. THE Fetch_Proxy SHALL cache successful responses, SHALL rate limit each client, SHALL cap the upstream body size, SHALL be an Allow_List-only fetch (no open relay), SHALL run locally for tests and SHALL deploy as a Cloudflare Worker with steps in `proxy/README.md`.
2. THE App SHALL be fully usable through the Manual_Adapter when no proxy is configured.
3. THE Verify_Script SHALL cover: a lookup of one ID present in the built Capture_Index (status only, no lesson fetched or stored), the Live_Check wording for found, nothing found and unavailable with the network call mocked, and the Fidelity_Fixtures of Requirements 22 and 23.

### Requirement 28: Carry the asset addresses real captures contain

**User Story:** As a teacher whose lesson draws uploaded images, I want the archived images to be requested when I switch the mode on, so that the sketch can draw.

Measured background: all 24 real asset addresses seen so far are 133 characters and have one shape, `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/<40 hex>-<40 hex>.<extension>`. One real lesson has 21 assets. Build f087503 dropped every asset address longer than 100 code points, so no image request was ever made.

#### Acceptance Criteria

1. THE Fragment_Codec SHALL keep an asset reference whose address is up to 300 code points long, and SHALL keep at least 40 asset references per lesson.
2. THE Fragment_Codec SHALL write an address of the known shape above in a compact form (the two hex runs and the extension) and expand it on decoding to exactly the original text. An address of any other shape SHALL be written in full.
3. THE Fragment_Codec SHALL still drop a reference whose address exceeds 300 code points, because a cut address names a different file.
4. FOR ALL lists of references, encoding then decoding SHALL return the same names and addresses when each is within the limits (round-trip property, covering both shapes).
5. A lesson with 21 assets of the known shape and a lesson file of 3,000 characters SHALL encode within the Fragment_Limit, and `docs/fragment-encoding.md` SHALL record the measured length.
6. THE project fixtures that carry asset references SHALL use addresses of the known shape and length.
7. THE browser verification SHALL open a Replacement_URL for a lesson with real-shape asset addresses, turn Archived_Image_Mode on, and assert that a request to `web.archive.org/web/<timestamp>im_/<address>` is made for each used asset (answered by the test, not the network), that the sketch finishes, and that the canvas holds drawn pixels.

### Requirement 29: Read 24-character Trinket IDs

**User Story:** As a teacher whose embed address carries a long ID, I want it looked up like any other.

Measured background: the index build saw 6,021 distinct 24-character IDs that the parser could not read (python 3,134, python3 1,448, glowscript 705, html 366, java 88, pygame 107, music 114, blocks 51, R 8).

#### Acceptance Criteria

1. THE Reference_Parser SHALL read a Trinket_ID of 10, 12 or 24 lowercase hex characters, in an address and as a bare ID, with the boundary rules of Requirement 1.
2. THE Index_Builder SHALL write an entry for an eligible row whose ID has 24 characters, and THE shard decoder, the Index_Lookup and the capture URL builder SHALL accept it.
3. THE index SHALL be rebuilt from the cached CDX pages without a new request to the archive, and `docs/index-build.md` SHALL record the entry count before and after, per type.
4. THE tests SHALL cover a 24-character ID in the parser (properties included), the row decision, the shard tuple, the lookup and the capture URL.

### Requirement 30: Show a lesson coming back, and say what the visitor must do

**User Story:** As a judge or a teacher opening the page, I want to see within seconds what the app does, and for a real lesson I want to know exactly which steps are mine.

#### Acceptance Criteria

1. THE first screen SHALL offer a control labelled "Watch a demonstration" that, with no network request, takes a dead embed address written for this project through the same stages as a real embed: parse, look-up in a bundled demo index, read the bundled demo capture through a Capture_Adapter, extract the lesson, run it in the Runner, and build the Replacement_URL.
2. THE demonstration SHALL state in text, wherever its result is shown, that the lesson was written for this project as a demonstration and is not a recovered lesson, and its capture SHALL carry `"__fixture": true`.
3. THE demonstration SHALL show each stage with its state (waiting, done, failed) in an ordered list, and SHALL show the drawing within the Runner without the visitor pasting anything.
4. THE paste area for the visitor's own embeds SHALL stay the first and primary control, and the demonstration SHALL not read or write the Capture_Index of real embeds.
5. WHEN a recoverable real embed is selected and no proxy is configured, THE App SHALL show the manual steps as a numbered list with a state for each (to do, done), where "open the capture" becomes done when the visitor has activated the link, "copy the page source" is shown as the visitor's own step, and "paste" becomes done when a lesson was read or failed when the text held none.
6. THE App SHALL set all user-facing wording to say what was found, what was not and what the visitor must do, and SHALL not state any figure beyond the measured ones.
7. THE App SHALL use one typeface vendored under `app/public/fonts/` with its licence text, listed in `THIRD_PARTY_NOTICES.md`, and SHALL load no font or style from another origin.
8. THE theme SHALL keep body text at contrast 4.5:1 or more and control boundaries at 3:1 or more (checked by the contrast test), a visible focus indicator, a 320 px wide layout without horizontal scrolling, and no animation under `prefers-reduced-motion: reduce`.
9. THE only animation SHALL be a "frame coming back to life" transition on the demonstration and recovery result (a frame drawn dead, then lit), and it SHALL not run when a lesson is merely listed.
10. THE verification SHALL save screenshots at 1280x800 and 390x844 under `docs/screens/` of the first screen, the finished demonstration, a real indexed ID waiting for the manual paste, a lesson that can't run here, and the standalone Runner opened from a Replacement_URL.

### Requirement 31: Documentation, one product name, CI, and the end-to-end check

#### Acceptance Criteria

1. THE product name SHALL be defined in one configuration constant that the UI and the docs build read, and the live URL SHALL appear in exactly one marked line of `README.md`.
2. THE `README.md` SHALL state what the project is and for whom; the measured numbers with their scope (the one sample of 60 sampled, 41 answered, 9 usable, as one observation; the worksheet of 14; index totals per type and the Capture_Cutoff; the fixture-based engine table, with no claim about real lessons beyond what is measured); how to use it (manual path first); what leaves the browser; how to run, test, rebuild the index and deploy the proxy; the licence and third-party notices; that recovered lessons belong to their authors, that the Internet Archive's terms of use govern its captures, that whoever recovers a lesson is responsible for having the right to reuse it; and a credit to the Internet Archive's Wayback Machine.
3. THE CI workflow SHALL run typecheck, test and build on push and pull request, and the Pages workflow SHALL deploy `dist/` from `main` with the official Pages actions, every action pinned to a version.
4. THE single Playwright check SHALL paste a fixture embed, see `recoverable`, supply the fixture capture, run the lesson, read the Replacement_URL, open it in a fresh page and confirm no request for lesson data, and SHALL be excluded from `npm test`.

### Requirement 32: Load archived images by a rule that finds a usable capture

**User Story:** As a teacher whose Processing or turtle lesson draws uploaded images, I want the archived images that exist to load, all of them, quickly, and I want to see what happened to each.

Measured background (outside check of build c5f3112 with a real Processing lesson that used 3 PNG assets, all archived): `https://web.archive.org/web/<lesson capture timestamp>im_/<asset address>` redirected to the capture nearest in time, an HTTP 500 `text/html` capture from the same day, and the browser blocked it (`ERR_BLOCKED_BY_ORB`). The same asset with timestamp `2` (the archive redirects to its latest capture) or with the 2026-08-29 capture timestamp returned HTTP 200 `image/png`. The lesson built two file names at run time (`"prefix_" + str(i) + ".png"`) and only one of the three assets was requested, because the Runner preloaded only names that appear literally in the source. A turtle game with 21 assets was still loading after 12 seconds. An `<img>` element can observe only load or error; no CORS-readable API is available to ask the archive which capture is an image.

#### Acceptance Criteria

1. FOR each asset, THE Runner SHALL try these Image_Attempts in order and stop at the first that loads as an image: (a) timestamp `2` (the archive's latest capture), (b) the lesson's capture timestamp, (c) the Capture_Cutoff timestamp (the capture nearest the shutdown). An attempt whose timestamp equals an earlier one, or that is not 14 digits (except `2`), SHALL be left out.
2. THE Runner SHALL record for each asset which attempt loaded, or that none did, and SHALL show it beside the asset in the asset list and in one summary line in the images section. The program's own output SHALL NOT receive that line; it receives only a note for each image that did not load.
3. WHILE Archived_Image_Mode is on, THE Runner SHALL make every asset in the lesson's asset list available to `loadImage`, `addshape` and `open`, whether or not the name appears literally in the source.
4. THE Runner SHALL load at most 6 images at a time, SHALL give each attempt and each asset the times that Requirement 37.1 sets (first build: 8 and 15 seconds, replaced after the measurement), and SHALL treat an asset that exceeds its time as failed.
5. WHILE images load, THE Runner SHALL show "N of M images loaded" (with ", F not loaded" added when some failed), SHALL keep Run disabled, and SHALL start the program once every asset has settled (loaded or failed).
6. THE Stop control SHALL cancel the image loading, settle the rest as failed and not start the program.
7. WHILE Archived_Image_Mode is off, THE Runner SHALL send no request (unchanged from Requirement 19.7).
8. `docs/runtime-fidelity.md` SHALL state the rule and its limits: a latest capture newer than the lesson may differ from the image the author used; an asset whose three attempts all fail is reported as not loaded, and the archive may still hold a good capture at another time; up to 3 requests per asset; the successful address is requested a second time by the engine's own image loading.
9. THE browser verification SHALL intercept the archive locally and check: the first attempt answered 500 `text/html` and the second 200 `image/png` (the second is the one reported as loaded); names built at run time are all requested and found by the program; 21 assets load with no more than 6 in flight, progress text is shown, and Run starts only after every asset has settled, including one that never answers.

### Requirement 33: A runner page without policy violations, and an editor that scrolls

#### Acceptance Criteria

1. THE Runner page SHALL log no Content Security Policy violation when it runs a turtle, a Processing or a plain lesson.
2. THE `style-src` of the Runner page SHALL NOT contain `'unsafe-inline'` in the built page. IF a vendored engine file inserts a fixed inline style element, THEN THE policy SHALL allow exactly that element by its SHA-256 hash, and a test SHALL compute the hash from the vendored file and fail when it differs.
3. THE line-number gutter SHALL scroll with the code in the standalone Runner and in the sandboxed frame, down to the last line, at any number of lines, and a browser check SHALL compare the gutter and the code positions after scrolling.

### Requirement 34: Exact words for exact states

**User Story:** As a teacher, I want the page to say exactly what happened to each lesson, so that "revived" is never said of a lesson that cannot run.

#### Acceptance Criteria

1. THE App SHALL describe a Lesson with exactly one of: "read from a capture" (the Extractor returned a Lesson), and, within that, the Fidelity_Class "runs here", "runs with notes" or "can't run here". The Fidelity_Class `runs` of Requirement 6 is renamed "runs here" everywhere (types, text, docs).
2. THE App SHALL NOT use the word "revived" in the interface, the report or the documentation. The summary SHALL read "R of T read from a capture" followed by the counts of each Fidelity_Class, for example "2 of 5 read from a capture (1 runs here, 1 runs with notes, 0 can't run here)".
3. THE Batch_Report row SHALL carry the lesson state (not read yet, awaiting a capture, failed with the error kind, read from a capture) and, for a read Lesson, its Fidelity_Class and the identity result of Requirement 35.
4. WHEN the Fidelity_Note of a lesson would state the same sentence twice (the python3 sentence as the type note and as a lesson note), THE App SHALL state it once, in the panel and in the Runner.
5. AT 390 px wide THE batch table SHALL show one block per embed with a label for each value, and SHALL not need sideways scrolling.

### Requirement 35: Check a pasted page against the embed it was pasted for

Measured background (7 of 7 real captures): the lesson object has `shortCode`, equal to the 10-character embed ID, and `id`, a 24-character hexadecimal string. That a 24-character embed ID equals `id` is presumed and not verified.

#### Acceptance Criteria

1. THE Extractor SHALL return `shortCode` and `objectId` (from `id`) when they are strings, and SHALL ignore them otherwise.
2. THE Identity_Check SHALL compare, case-insensitively, a 10- or 12-character selected ID with `shortCode`, and a 24-character selected ID with `objectId`. Equal is a match. Present and different is a mismatch. When the key that applies is absent, the result is "could not be matched" (even if the other key is present).
3. ON a mismatch THE App SHALL say which lesson the page is for (its `shortCode`, or its `id`), SHALL NOT mark any lesson as read for the selected embed, SHALL NOT run it or build a link for it, and SHALL offer to treat the page as its own entry.
4. WHEN the visitor chooses to treat the page as its own entry, THE App SHALL look up the ID of the page (its `shortCode`, else its `id`) as it does for a pasted ID. IF that ID is recoverable, THE App SHALL add it to the batch and open it with the page; OTHERWISE THE App SHALL say that the ID has no capture address to cite and use nothing.
5. ON "could not be matched" THE App SHALL say so and continue only after the visitor acknowledges with a control labelled "Use it anyway, unverified". A lesson used this way SHALL carry "identity not verified" in its panel and in the report.
6. THE Fixture captures SHALL carry the `shortCode` of their embed ID and a 24-character `id`; a fixture for the mismatch and one with neither key SHALL exist.
7. FOR ALL selected IDs and lesson identities, the result SHALL be a function of those values only and SHALL never throw (property).

### Requirement 36: The demonstration happens in the dead frame

#### Acceptance Criteria

1. THE frame that shows "No signal" at the top of the first screen SHALL be the frame in which the demonstration lesson runs: when the Runner has the lesson, that same element changes from dead to lit (Requirement 30.9) and the "No signal" text is hidden.
2. WHEN the demonstration starts, THE App SHALL scroll that frame into view (no smooth scrolling under `prefers-reduced-motion`), also on a 390 px wide screen, and SHALL give the frame the full width of the first screen while the demonstration is shown.
3. WHEN the demonstration is started again, THE frame SHALL return to dead and be lit again.
4. THE stage list, the demonstration notice and the replacement panel SHALL stay below the frame.
5. THE browser verification SHALL check at 1280x800 and 390x844 that after the demonstration the frame in the first screen is lit, holds the Runner, is the element with the "No signal" text, and is within the viewport after the start.

### Requirement 37: Archived image limits set from measured archive times

**User Story:** As a teacher whose lesson draws archived images, I want the images the archive has to load, and I want to be asked before the Runner spends minutes on images the archive never kept.

Measured background (outside re-check of build 0add28f, a real Processing lesson with 3 PNG assets): the archived address redirected to a good 2026-08-29 PNG capture and the request then ended `net::ERR_ABORTED`; curl needed 3.8 to 6.5 s to the first byte for each address. The probe `tests/e2e/archive-timing.ts` reproduces this with public images that are not lesson assets and records the load times at parallelism 1, 3 and 6 (`docs/runtime-fidelity.md`).

#### Acceptance Criteria

1. THE Runner SHALL give one attempt at most the time `docs/runtime-fidelity.md` derives from the probe (at least 1.5 times the longest load the probe measured), and one asset at most 1.5 times that, and SHALL state both numbers and the probe's times in that document.
2. WHEN a request is still in progress at its limit, THE Runner SHALL abandon it only if the platform gives no sign that data is arriving. `docs/runtime-fidelity.md` SHALL state what the platform exposes for a cross-origin `Image` (measured by the probe).
3. THE Runner SHALL keep at most 6 images loading at a time and SHALL NOT repeat a request that failed except through the fixed attempt list of Requirement 32.1.
4. WHEN the first 3 assets to settle have failed on every attempt and no asset has loaded, THE Runner SHALL stop starting new assets, SHALL say so in the images section with the number of assets left, and SHALL offer two controls: one that tries the rest and one that skips them. Assets in flight SHALL finish.
5. WHEN the visitor skips the rest, THE Runner SHALL report each skipped asset as "not loaded (skipped, no request was made)", SHALL send no further request, and SHALL start the program. Stop SHALL cancel the question like any other loading.
6. THE question SHALL be asked at most once per run, and never while any asset has loaded.
7. THE browser verification SHALL intercept the archive locally and check: 21 assets that all answer with an error show the question after 3 assets have failed, and no request is made for an asset that had not started when the question appeared (at most 6 are in flight) until the visitor answers; "try the rest" loads the rest; "skip" starts the program with the rest reported as skipped.

### Requirement 38: Wording rules for everything a judge reads

#### Acceptance Criteria

1. THE documents `README.md`, `docs/README.template.md`, `docs/kiro-usage.md`, the other `docs/*.md` files the README links, `docs/submission.md`, `.kiro/steering/*.md` and every string the app and the Runner show SHALL follow these rules. Code identifiers, quoted error messages, licence texts and the generated engine tables are exempt.
2. Negatives SHALL be contractions or recast as what the thing does. In the page (the source and the built page), `README.md`, `docs/submission.md`, `docs/kiro-usage.md` and every string the app and the Runner show, there SHALL be none of "does not", "is not", "are not", "was not", "were not", "do not", "did not", "has not", "have not", "had not", "will not", "would not", "could not", "should not", "must not", "can not" and "cannot". In the other listed documents at most 2 of the first six per document.
3. A contrast SHALL be two plain statements. "not X but Y" and "X rather than Y" SHALL NOT appear. Cause and consequence SHALL be two sentences or joined with "so"; "which is why" SHALL NOT appear.
4. The words usually, typically, generally, roughly, mainly, commonly, widely, slightly and gradually SHALL appear at most 2 times per document. "tends to" and "depends on" SHALL appear at most 2 times per document in total.
5. "genuinely", "reliable", "worth knowing", "non-negotiable" and "built around" SHALL NOT appear. A product, file or object SHALL NOT be the subject of "carries".
6. A question SHALL NOT be answered in the next word. En dashes SHALL NOT appear. Em dashes SHALL appear at most 3 times per 1000 words.
7. A test SHALL enforce these rules on the listed documents and on the UI strings.
8. THE test SHALL also read the built page: `dist/index.html`, built by the test when it is missing or older than its sources, with the same rules and the zero allowance of 38.2. A check that opens the built page in a browser (Requirement 61) SHALL apply the same rules to the visible text it reads.

### Requirement 39: Submission text

#### Acceptance Criteria

1. `docs/submission.md` SHALL have five sections ready to paste into the Devpost form: name, category and a tagline under 140 characters; description of features and functionality; how Kiro was used, one answer per organizer prompt; third-party code and data with licences; testing instructions for judges.
2. THE description SHALL quote only short phrases of Trinket's shutdown notice, give the measured figures with their scope (the one sample of 60 sampled, 41 answered, 9 usable, as one observation and not a rate; the worksheet of 14; seven real lessons checked), and state the limits: manual copy step, `python3` and server-side types, images only if the archive kept them.
3. THE Kiro section SHALL say Kiro CLI was the only surface used and that no Kiro power was used.
4. THE third-party section SHALL state that no recovered lesson is in the repository.
5. THE file SHALL follow Requirement 38.

### Requirement 40: The repeated outside check, in every document that cites it

#### Acceptance Criteria

1. `README.md` (from `docs/README.template.md`), `docs/kiro-usage.md`, `docs/runtime-fidelity.md`, `docs/submission.md` and the first-screen "What to expect" text SHALL give the check of build ab5882a: 6 of 7 real recovered `python` lessons finished. They SHALL also give the history 2, 4, 5, 6 with what changed at each step (two turtle lessons; both Sense HAT lessons; the fork as the `python` default, fixing the turtle lesson that uses 0-255 colour integers; archived images with measured limits, fixing the Processing sketch whose 3 of 3 images loaded from the latest capture).
2. THE documents SHALL state the cause of the seventh: a circular import (a sibling module imports `main` and a name is used before it is defined). With archived image mode on, its 21 images got no image capture from the archive on any attempt.
3. THE documents SHALL say this is one convenience sample of seven lessons of type `python` and not a rate. No lesson text SHALL be added.
4. `docs/kiro-usage.md` and `docs/submission.md` SHALL give the session count as fifteen including the current one, two of them resumed after an outside interruption.
5. THE wording test SHALL check table rows as well as prose. A table row SHALL follow Requirement 38 except for code spans, quoted error messages and the generated engine tables, which stay exempt. `docs/kiro-hooks.md` SHALL be revised until it passes.

### Requirement 41: Hooks that see work done through the shell

#### Acceptance Criteria

1. A hook after each shell command SHALL compare the working tree with what it saw last time (a stored list of size and modification time per file, outside git) and, when files under `core/src`, `app/src` or `tests/` changed, run the related Vitest files. A change with no mapped test file SHALL run the whole `tests/core` for `core/src` and the whole `tests/app` for `app/src`; browser checks under `tests/e2e` stay manual. The first run SHALL record a baseline and run nothing.
2. THE capture guard SHALL inspect files created or changed by a shell command with the same rule as the write guard, and SHALL report an unmarked real-looking capture to the agent as soon as the command ends.
3. A git pre-commit check SHALL run the same rule over staged files and refuse the commit on a match. `npm run prepare` SHALL install it, and it SHALL not overwrite a hook the user already has.
4. Every hook SHALL log one line to `.kiro/hooks/hook-runs.log`. Each new hook SHALL be exercised in the session that adds it, and `docs/kiro-hooks.md` and the hooks paragraph of `docs/kiro-usage.md` SHALL state what the log then shows, including what was not exercised.
5. THE rule SHALL live in one module of `scripts/hooks/` that the write guard, the shell guard and the pre-commit check share, and `tests/scripts/hooks.test.ts` SHALL cover it.

### Requirement 42: A short manual step that is hard to get wrong

#### Acceptance Criteria

1. THE lesson panel SHALL detect the visitor's platform and browser from `navigator` and state the exact keys for view source, select all and copy for it (Windows and Linux, macOS with Chrome, Edge, Firefox or Safari). For a phone it SHALL say which route to use. An unknown platform SHALL get the keys for every platform listed.
2. "Save the page and drop the file here" SHALL be offered beside copying as an equal alternative, with a file chooser for devices that have no drag and drop.
3. THE app SHALL accept: page source text; a saved `.html` page; a saved `.mhtml` file (quoted-printable and base64 parts); a saved `.webarchive` file (property list in binary or XML form); pasted rendered text when it still holds the lesson object; and a dropped link. What each browser's save produces SHALL be tested and the inputs that cannot work SHALL be listed in `docs/adapter-contract.md`.
4. A dropped or pasted capture link SHALL be recognized as a link. THE app SHALL say why a link alone cannot be read from this page and show the steps again.
5. WHEN the input holds no lesson, THE app SHALL say which of these it is and what to do: the Wayback toolbar version of the page, Trinket's shutdown notice, the archive's "not archived" page, rendered text with no lesson, an empty input, or the page of another embed. WHEN the toolbar version holds the lesson, THE app SHALL read it and say that the archive rewrote some addresses in it.
6. Reading a saved file SHALL stay text only: nothing from it is executed, rendered or put in `innerHTML`.
7. Each accepted input kind and each wrong input kind SHALL have a browser check.

### Requirement 43: A shorter step, if one exists without a server or an extension

#### Acceptance Criteria

1. Each way of reading the capture from the page SHALL be tried in a browser before it is relied on: `fetch` with CORS, `fetch` with `no-cors`, an iframe, and a bookmarklet run on the capture page. `docs/adapter-contract.md` SHALL record each attempt, its result and the reason (CORS, opaque responses, cross-origin frames).
2. WHERE a bookmarklet works, THE lesson panel SHALL offer it as an optional desktop shortcut: the visitor adds it once, then clicks it on the capture page. It SHALL read the page's own source on the archive's origin, compress it and open this app with the data in the URL fragment. THE app SHALL read the fragment on load, remove it from the address bar, take the page through the same checks as a pasted page, and open it as its own entry when the page names an ID found by the lookup.
3. THE bookmarklet SHALL contain no data, make no request other than reading the page it runs on, and open only this app's address. THE app SHALL treat the fragment as untrusted text.
4. THE panel SHALL say the bookmarklet needs a desktop browser and was not tested on a phone, and SHALL keep the paste and drop routes as the default.

### Requirement 44: Language rules for lessons of type `python`

#### Acceptance Criteria

1. THE Runner SHALL choose the language flags for a lesson of type `python` by the rule in Trinket's `public/js/skulpt/wrapper.js` (trinket-oss revision 1426558f263eafb2a796a00c084d28c0a59f7fd4, lines 344 to 425), which `core/src/language-rules.ts` SHALL copy value for value: a first line `# python <digit>` selects the Python 2 settings for 2 and the default settings for any other digit; otherwise a first line `#!...python<digit>` selects the Python 3 settings for 3 and the Python 2 settings for any other digit; otherwise the default settings. The default settings differ from Python 3 only in `print_function: false`.
2. A lesson of type `python3` SHALL keep the engine's own Python 3 flags, because Trinket ran that type on a server and this rule belongs to its browser runtime.
3. THE Runner SHALL map the three settings objects onto each engine's own presets by key (the engines ship different key sets), SHALL leave out a key neither engine reads, and SHALL state in `docs/runtime-fidelity.md` what each mapping does, including the stock engine's `python3` switch.
4. THE Runner page SHALL state the rules applied to the lesson and what they change for the reader (the print statement is accepted, `print(a, b)` shows a tuple, `/` between integers).
5. THE measurement SHALL run every Fidelity_Fixture under both engines with the engine's own Python 3 flags and under the rules, and `docs/runtime-fidelity.md` SHALL record both results per row, say which fixtures changed and why, and say what happens where the stock engine cannot follow the rules.
6. THE fixtures SHALL include a print statement, `raw_input`, integer division, a `#!` line for Python 2, a `#!` line for Python 3 and a `# python 2` line, each with the exact output it must print.
7. FOR ALL strings, `languageRulesFor` SHALL return one of three names and SHALL NOT throw.

### Requirement 45: A way back for a lesson that does not fit a link

#### Acceptance Criteria

1. WHEN the encoded lesson is longer than the fragment limit, THE App SHALL say in the replacement panel why no link is offered (the length, the limit and what the limit protects) and SHALL offer two downloads: the lesson files as a zip, and one self-contained HTML page that holds the Runner, both engines and the lesson.
2. THE zip SHALL hold each file under a safe name (no directory part, no `..`, no duplicate) and a `README.txt` with the same provenance statement the Runner shows: an archived copy by its original author, the capture date and the Wayback address.
3. THE HTML page SHALL run without a network request for the lesson, SHALL show the same provenance text as the Runner, SHALL contain no other lesson than the one it was made for, and SHALL be built from a template made at build time from the same Runner code and vendored engines.
4. THE Runner page policy for the standalone page SHALL allow only inline scripts and styles by hash and SHALL keep `connect-src` at none.
5. A lesson whose encoded fragment is up to MAX_MESSAGE_FRAGMENT_LENGTH SHALL run in this page's Runner. The limit SHALL be raised from 64 KiB to 1 MiB so that the largest lesson of the 55-capture sample (184,851 characters encoded) runs.
6. A browser check SHALL open a lesson over the limit, download both files, check the zip content and provenance, open the downloaded page from disk and run it.

### Requirement 46: Floods of output, and the state of a long run

#### Acceptance Criteria

1. THE output pane SHALL keep at most OUTPUT_CAP_CHARS characters, the tail of the output, and SHALL say how many characters were dropped from the start, outside the program's own text.
2. THE page SHALL stay responsive during a flood: the pane is redrawn at most once in 50 ms, and Stop SHALL end the run within RUNNER_STOP_TIMEOUT_MS while the program prints without a pause.
3. WHILE a program runs, THE Runner state text SHALL read "Running, press Stop to end". A Processing sketch or a turtle drawing SHALL show its first frame before the state is first read as running for one second.
4. A fixture that prints in an endless loop and a browser check SHALL cover the cap, the drop count, responsiveness and Stop.

### Requirement 47: A second outside measurement, and a proxy that decodes gzip

#### Acceptance Criteria

1. `README.md` (from `docs/README.template.md`), `docs/kiro-usage.md`, `docs/runtime-fidelity.md`, `docs/submission.md` and the first-screen "What to expect" text SHALL give the random-sample measurement of build a41aa12 as a second measurement, separate from the seven-lesson history: 55 of 55 held a lesson; the run outcomes; the causes traced outside the repository. The seven-lesson history SHALL stay.
2. THE documents SHALL mark the place for the measurement of the build with these fixes and SHALL NOT predict it.
3. THE proxy handler SHALL return decoded text when the upstream body is gzip, with or without a `Content-Encoding` header, and a test SHALL cover a gzip-encoded upstream body.

### Requirement 48: The third measurement, and the corrected record

#### Acceptance Criteria

1. THE block between `<!-- measurement-3:pending -->` and `<!-- measurement-3:end -->` in `docs/runtime-fidelity.md` SHALL hold the outcome table of the same 55 captures run on build fa036f3 beside the outcome table of build a41aa12: per type the lessons that finished, were still running at 15 seconds, got the class "can't run here", stopped with a `SyntaxError`, stopped with a `NameError`, and any other outcome. THE markers SHALL be replaced by the table and the "not yet measured" text SHALL be removed.
2. THE figures SHALL be given as the user measured them: `python` (40) 25, 9, 4, 0, 2 (build fa036f3) against 19, 8, 4, 6, 3 (build a41aa12); `python3` (15) 5, 0, 4, 4, 1 and 1 `NotImplementedError` (base64) on both builds.
3. THE documents SHALL say what the measurement is: one random sample of 55 captures from the index, measured twice, on one machine; "finished" means the program ended without an error within 15 seconds and does not mean that its output matches what Trinket showed. THE documents SHALL NOT call it a rate for the index, for the 4,536 files or for embeds with no capture.
4. THE documents SHALL name the seven lessons that changed (the five print-statement lessons, the `raw_input` lesson and the entity-escaped lesson now finish; the 50,050-character lesson now starts and was still running at 15 seconds), the causes of what remains (two `python` `NameError`s that are undefined names in the lessons; three `python3` lessons that begin with a bare web address on line 1 and one with an unfinished assignment, all invalid Python as archived), and that the original seven lessons were re-run on fa036f3 with images off and are unchanged.
5. `README.md` (from `docs/README.template.md`), `docs/submission.md`, `docs/kiro-usage.md` and the first-screen "What to expect" text SHALL give the third measurement and SHALL NOT keep a sentence that says it is not in yet.
6. `docs/kiro-usage.md` SHALL correct the record of the brief that said Trinket's default for `python` was Python 2: the file `wrapper.js` was read and the default is the Python 3 settings with the print function off. IT SHALL say this is the third place where the brief was wrong and the source settled it, and SHALL name the other two.
7. THE new text SHALL pass the wording test.

### Requirement 49: HTML lessons, a second runner kind

#### Acceptance Criteria

1. THE App SHALL run a lesson of type `html` on a second static page, `html-runner.html`, with its own script. A Replacement_URL and a Replacement_Snippet for a lesson of type `html` SHALL point to that page. `runner.html` SHALL stay the page for `python` and `python3`.
2. `core/src/html-lesson.ts` (pure, no DOM, no network) SHALL assemble one page of the lesson from its files: the file named `index.html` (or the first `.html` file when there is none) with each sibling resolved. IT SHALL resolve `<link href>` of a style sheet and `<script src>` to the lesson file of that name and put the file's text inline, `<img src>` and the other attributes that name a resource (`src`, `srcset`, `poster`, `data`, `background`) and `url(...)` and `@import` in style sheets, `<style>` elements and `style` attributes to a lesson file or to an asset name, and `<a href>` to another `.html` file of the lesson as a link to that page. Names SHALL be compared after removing the query string and fragment, decoding percent escapes, removing a leading `./` and `/`, and, when no exact match exists, ignoring case and then the directory part. A deferred script SHALL keep its order and run after the document is read.
3. THE assembler SHALL report, for the page it built: the external hosts it refers to (each as scheme and host, with the kinds of reference: image, script, style sheet, frame, media, font, text in a script), the assets it needs (by asset name), the files it refers to that the lesson does not have, the other `.html` pages, and the links that lead out. A host named only by an `<a href>` is not a host the page needs and SHALL be listed as a link that leads out. XML namespace addresses SHALL NOT be listed as hosts. THE assembler SHALL never throw, and SHALL leave no relative reference that points outside the page: what it cannot resolve becomes an empty image or is removed, and is reported.
4. THE page the lesson runs in SHALL be a sandboxed frame (`sandbox="allow-scripts"`, with no `allow-same-origin`, `allow-popups`, `allow-top-navigation`, `allow-forms` or `allow-modals`) so that the archived scripts run only inside an opaque origin. THE frame SHALL be a real page of this site (`lesson-frame.html`), not a `srcdoc`, `data:` or `blob:` document, because a document of those kinds inherits the policy of the page that holds it and cannot be given its own.
5. BY default the frame SHALL make no network request. `lesson-frame.html` SHALL receive the assembled page and a Content-Security-Policy from `html-runner.html`, add that policy as a `<meta>` element before any lesson content is written, check with a request to a blocked address that the browser reports a violation (`securitypolicyviolation`), and only then write the lesson. IF the browser does not report the violation THE frame SHALL write nothing and SHALL say so. `core/src/html-lesson.ts` SHALL build the policy: `default-src 'none'`; scripts and styles inline; `img-src`, `font-src`, `media-src`, `connect-src`, `frame-src` and `script-src` each with only the origins the visitor allowed, and `web.archive.org` in `img-src` only while archived images are on and at least one loaded; `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`.
6. THE documents SHALL state what each layer stops, as measured. A form submission is stopped by `form-action 'none'` and `window.open` by the sandbox. A script in the lesson that sets the frame's own address is not stopped by the lesson page's policy; it is stopped by the policy of the page that holds the frame: `html-runner.html` sets `frame-src 'self'`, and a frame's navigations are checked against its embedder's `frame-src`. A control (the same frame held by a page with no `frame-src`) SHALL show that the request is made without it. An `<a>` that leads out SHALL be made inert, a `<meta http-equiv="refresh">` and a `<base>` SHALL be removed, and the page SHALL say that a link out was not followed. `docs/html-lessons.md` SHALL give the security position in full: what the sandbox stops, what the lesson page's policy stops, what the embedder's policy stops, what none of them stops, and that it was measured in Chromium only.
7. THE lesson view SHALL list, before anything is requested, the external hosts the page refers to and the Trinket-hosted images it needs. Each external host SHALL have its own control, off at the start, that allows requests to that host and no other. Trinket-hosted images SHALL have the archived image mode of Requirement 19 and 32 (off at the start, the same attempt rule, the same limits and the same stall question). Changing a control SHALL show the page again. Neither choice SHALL be carried in a Replacement_URL.
8. THE class of an `html` lesson SHALL be one of `runs here`, `runs with notes` or `can't run here`. `runs with notes` applies when the page needs images, refers to external hosts, refers to files the lesson lacks or has links that lead out, and the notes SHALL name them. `can't run here` applies when the lesson has no `.html` file or every `.html` file is empty, and the cause SHALL be named. The Fidelity_Classifier and the page SHALL use the same function, so they cannot disagree.
9. THE page SHALL have the same editor (every file of the lesson, editable), the same provenance text, the same "What to expect" caveat, a Refresh control in place of Run and Stop, and a way to choose the page when the lesson has several `.html` files. Refresh SHALL read the editor again and show the page again from the start. THE lesson panel SHALL offer the same replacement link, iframe snippet and, for a lesson over the link limit, the zip and the one-page download. THE one-page download of an `html` lesson SHALL hold the assembled page inside a sandboxed frame with the policy of requirement 49.5 and no allowed host.
10. FIXTURES written for this project SHALL cover: a page alone; a page with a style sheet; a page with a script; a page with a script of about 12 kB; a lesson with an empty extra file; a page with 3 and a page with 11 image assets (the asset address shape of the python fixtures); a page that refers to a video embed host and a blog image host; a lesson of several pages that link to each other; a lesson whose original address has a query string; and a page whose scripts try to reach the network in every way the policy covers.
11. FOR ALL file sets, `assembleHtml` SHALL NOT throw, SHALL be the same on a second run, and SHALL leave text that has no reference unchanged; FOR ALL origin lists the policy SHALL name no origin the list lacks.

### Requirement 50: What each type does, with the numbers

#### Acceptance Criteria

1. `core/src/type-support.ts` SHALL state, for each of the nine recognized types, whether the App runs it and with which runner (`python` and `python3` on the Python runner, `html` on the HTML runner) or reads it and offers its files without running it (`glowscript`, `blocks`, `music`, `java`, `R`, `pygame`). Every place that says which types run SHALL take the answer from that one table.
2. FOR `glowscript`, `blocks`, `music`, `java`, `R` and `pygame` THE App SHALL read the lesson from the capture, show its files as read-only text with the capture date, the Wayback link and the archived-copy statement, say "can't run here" with the type as the cause, offer no Run or Refresh control, and offer the files as a zip. A lesson of type `blocks` or `music` stores one plain text that is not Python and SHALL be shown as that text under a name that does not say `.py`.
3. A fixture capture SHALL exist for each of those six types, and a test and a browser check SHALL show the behaviour of requirement 50.2 for each.
4. THE index wording, the per-type tables (`README.md` from its template, `docs/index-build.md`, `docs/index-format.md`, `docs/fidelity.md`, `docs/submission.md`), the first-screen text and the demonstration list of what the App can bring back SHALL give exact numbers per type from `app/public/index/manifest.json`: 7,601 `python`, 4,457 `python3` and 1,103 `html` captured IDs that run (13,161 in all), and 1,122 `glowscript`, 113 `blocks`, 329 `pygame`, 220 `music`, 456 `java` and 98 `R` that are read and offered as files only (2,338 in all). THE README table SHALL be written from the manifest and the type table, so it cannot drift, and a test SHALL check it.
5. THE documents SHALL say that a capture in the index can still hold no lesson, and that "runs" for `html` is measured on fixtures only: no figure exists for how many of the 1,103 `html` captures show their lesson here. THE outside look at 10 random `html` captures (all 10 held a lesson with an `index.html`; `style.css` in 5; a script file in 2; 3 to 11 images in 4; external hosts in 1; a query string in 7) SHALL be reported as that look and not as a rate.
6. THE Non-Goals SHALL no longer say that the App does not run `html`.

### Requirement 51: Browser checks for HTML lessons and the files-only types

#### Acceptance Criteria

1. A browser check SHALL open each HTML fixture of requirement 49.10 in the built page with every opt-in off and SHALL show, from the browser's own request log for the page and its frames, that no request left the origin that serves the app: no request to a second server that records what it receives, and none to `web.archive.org`. The fixture whose scripts try to reach the network SHALL try `fetch`, `XMLHttpRequest`, an image, a style sheet, a font, a script, a frame, a form, `WebSocket`, `EventSource` and `navigator.sendBeacon`.
2. A browser check SHALL turn one external host on and show that requests reach that host and not a second host named in the same page, and SHALL turn archived images on with the archive intercepted and show that only the archive's image addresses are requested, and none before the control is used.
3. A browser check SHALL show that the frame refuses a lesson when the policy is not applied, and that Refresh reads edited text.
4. A browser check SHALL show, for each of the six files-only types, the read-only files, the class, the cause, the provenance and the absence of Run and Refresh, and for a lesson with a Replacement_URL SHALL open that link and see the same.
5. A browser check SHALL record the measured result of a lesson script that sets the frame's own address, in the HTML runner and in a control whose embedder has no `frame-src`, and the two results SHALL match `docs/html-lessons.md`.

### Requirement 52: The proxy address as a build input, and one fact for the documents

#### Acceptance Criteria

1. `.github/workflows/pages.yml` SHALL pass the repository variable `VITE_PROXY_URL` to the build under the same name (Requirement 58.1 replaces the earlier name `PROXY_URL`). WHEN the variable is empty or unset AND the constant `PROXY_URL` in `core/src/product.ts` is `undefined` THE build SHALL have no proxy origin in any Content-Security-Policy, no proxy code path active, manual path only. WHEN the variable is empty or unset AND the constant is set THE build SHALL use the constant (Requirement 58.2).
2. `core/src/proxy-config.ts` (pure) SHALL validate the value: empty or unset is "no proxy"; otherwise it SHALL be an `https` URL with no username or password, no query and no fragment. For a local check, an `http` URL is accepted only when its host is `127.0.0.1`, `localhost` or `[::1]`. A bad value SHALL fail `vite build` and the workflow with one message that names the rule broken and does not print a credential.
3. `proxy/wrangler.toml` SHALL hold no account identifier and no secret. `npx wrangler deploy --config proxy/wrangler.toml` from a clean clone SHALL be the whole deploy once `wrangler login` is done. `npm run proxy:deploy` SHALL run it. `proxy/README.md` SHALL document `ALLOW_ORIGIN` (the Pages origin, no path), `CONTACT_URL`, how to read the Worker address, how to set the repository variable `VITE_PROXY_URL` and the constant `PROXY_URL`, and which steps were run from this repository.
4. ONE function in `core/src/proxy-config.ts` SHALL decide whether a proxy address is configured (the build variable, else the constant `PROXY_URL` in `core/src/product.ts`, which is `undefined` until the maintainer sets it). `README.md` (from its template), `docs/submission.md`, `docs/kiro-usage.md`, `docs/adapter-contract.md` and `proxy/README.md` SHALL take every statement about whether the proxy is deployed from that function, through marked blocks that `npm run build:docs` writes. A test SHALL fail when a marked block differs from the text for the current fact, and when any document outside a marked block says the proxy is not deployed or is deployed.
5. The documents SHALL keep the manual path described as the fallback in both states.

### Requirement 53: What the proxy fetches, how fast, and what the page does when it fails

#### Acceptance Criteria

1. THE proxy SHALL fetch only a raw capture of an embed page, `https://web.archive.org/web/<14 digits>id_/https://trinket.io/embed/...`. Archived images are not fetched by the proxy: the Runner loads them with `<img>` after the visitor opts in, so the proxy SHALL refuse an image capture address (`im_`) and every other address with 403 and no upstream request. Tests SHALL cover an `im_` address, the `2im_` form, a `web.archive.org` address of another host path, a `trinket.io` address without the archive, and a redirect to an image address.
2. THE proxy SHALL accept a cross-origin browser request only from `ALLOW_ORIGIN` when that is set: a request that carries an `Origin` header naming another origin SHALL get 403 and no upstream request. A request with no `Origin` header (a command line, a same-origin navigation) is not affected. The README SHALL say this checks browsers only and is not authentication.
3. THE proxy SHALL cache a 200 for a day, never cache an error, relay at most 2 MB after decoding, and make at most 2 upstream requests at once per instance with 2 retries on 502, 503 and 504. `proxy/README.md` SHALL state the rate behaviour toward the archive in numbers taken from the constants in `proxy/src/handler.ts`: at most 30 requests per client per minute accepted, at most 2 in flight per instance, at most 3 upstream attempts per accepted request, and no cache across instances.
4. WHEN the proxy answers with an error, does not answer within the timeout, or cannot be reached, THE lesson panel SHALL show the manual step for that lesson only, SHALL say that the proxy failed and give the reason in words, and SHALL leave the other lessons unchanged. A test SHALL cover an error status, a thrown network error and a timeout.

### Requirement 54: Sense HAT emulator coverage

#### Acceptance Criteria

1. THE App SHALL list, in `docs/runtime-fidelity.md` from a table in `app/src/runner/sense-hat.ts`, every public name of the Sense HAT Python API as it stands in Trinket's fork (`sense_hat/hat.py` and `stick.py` of skulpt-dist 0.11.1.34, read from the stdlib file in this repository) and whether the emulator supports it.
2. THE emulator SHALL support, with fixed values the page labels as emulated: `get_orientation`, `get_orientation_degrees`, `get_orientation_radians` and the properties `orientation`, `orientation_radians`; `get_compass`, `compass`, `get_compass_raw`, `compass_raw`; `get_gyroscope`, `gyro`, `gyroscope`, `get_gyroscope_raw`, `gyro_raw`, `gyroscope_raw`; `get_accelerometer`, `accel`, `accelerometer`, `get_accelerometer_raw`, `accel_raw`, `accelerometer_raw`; `set_imu_config` (with the type check of the fork); `get_temperature_from_humidity`, `temp`, `temperature`, `humidity`, `pressure`; `set_rotation`, `rotation`, `flip_h`, `flip_v`; `low_light`, `gamma`, `gamma_reset`; `colour` and `color` with `has_colour_sensor`; `stick` with `get_events`, `wait_for_event`, the five `direction_*` callbacks, `direction_any`, the `DIRECTION_*` and `ACTION_*` names and `InputEvent`; `AstroPi`.
3. THE page SHALL offer pitch, roll and yaw controls (degrees, 0 to 359) that set the emulated orientation, and five joystick buttons that add `pressed` and `released` events. The raw accelerometer values SHALL follow from pitch and roll, the compass heading from yaw. All other values are fixed. Every reading shown SHALL be labelled as emulated.
4. A call the emulator still lacks (`load_image`, `motion`, anything not in 54.2) SHALL end the run with an `AttributeError` whose message names the call, and the page SHALL list it. No call SHALL return a value silently when it is unsupported.
5. FIXTURES written for this project SHALL cover each group of 54.2 (orientation, compass, gyroscope, accelerometer and raw forms with `set_imu_config`, rotation and flips, joystick events, colour, and an unsupported call), and a test SHALL run each on both engines and compare the printed output with fixed expected text. The fixtures SHALL be shaped like lessons: a `trinketObject` page, a `main.py`.

### Requirement 55: The board beside the code

#### Acceptance Criteria

1. AT a viewport 1280 px wide and 800 px high THE runner page SHALL show the Sense HAT LED matrix, the Processing canvas and the turtle canvas beside the code and the output, with the top of each visible without scrolling the page, once the lesson is shown. At 390 px wide the sections SHALL stay in one column, in reading order.
2. A browser check SHALL measure the matrix, the Processing canvas and the turtle canvas against the viewport at 1280x800 and 390x844, SHALL fail when a board is below the fold at 1280x800 or beside the code at 390, and SHALL write the screenshots to `docs/screens/`.
3. THE change SHALL keep keyboard order (code, run controls, output, board) and respect `prefers-reduced-motion`.

### Requirement 56: A whole worksheet

#### Acceptance Criteria

1. WHEN the pasted text holds more than one distinct embed THE page SHALL show the count of distinct embeds and how many are recoverable.
2. WHEN a proxy address is configured THE page SHALL offer "Recover all". It SHALL work through the recoverable embeds one at a time: one request in flight, a pause of 2 seconds after each request (so that no more than 30 requests fall in a minute, the proxy's limit, even when every answer is cached), a Cancel control that stops after the current request, a state word per lesson (waiting, fetching, read, failed with the reason, skipped) and a count of how many are done. WHEN no proxy address is configured THE action SHALL NOT exist and the per-lesson manual path SHALL be unchanged.
3. AT the end THE page SHALL show one block: each original embed address mapped to its replacement address and iframe snippet (and `needs a manual step` for each lesson not read), and, when the pasted text was HTML or Markdown, a copy of the document with each dead iframe replaced. `core/src/rewrite.ts` (pure) SHALL do the rewrite: it replaces only the byte ranges of the embed addresses it was given, keeps every other byte, and is idempotent (rewriting its own output with the same map changes nothing). It SHALL replace an `<iframe ...>...</iframe>` element whose `src` is a mapped embed with the replacement snippet, and a bare address (Markdown link or text) with the replacement address. An embed it has no replacement for SHALL stay as it was and SHALL be listed.
4. Property tests SHALL show: bytes outside replaced ranges are unchanged; the rewrite is idempotent; with an empty map the output equals the input; the output holds no mapped embed address.
5. THE block SHALL contain no lesson code beyond what the replacement address carries.

### Requirement 57: The write-up of this session

#### Acceptance Criteria

1. `docs/kiro-usage.md` SHALL describe this session: what the spec caught, what it missed, and each place the brief was corrected by the source.
2. EVERY number in the new text SHALL be reproducible by a script in the repository; the text SHALL name the script next to the number.
3. THE new text SHALL pass the wording test.

### Requirement 58: The deployed proxy

#### Acceptance Criteria

1. `.github/workflows/pages.yml` and `scripts/check-proxy-url.ts` SHALL read the repository variable `VITE_PROXY_URL`, and no other name. The validation of Requirement 52.2 and the acceptance of an empty value SHALL stay. The check's one-line result SHALL say what the build will use: the validated variable, or, when the variable is empty, the address in `core/src/product.ts` (named by its origin) or the manual step only when that is `undefined`. It SHALL fail when a non-empty variable differs from the constant while the constant is set, and when the variable is set and the constant is `undefined`.
2. THE constant `PROXY_URL` in `core/src/product.ts` SHALL be `https://afterclass-proxy.ops-a0b.workers.dev`, the address the maintainer deployed. With the constant set and the variable empty, `vite build` SHALL use the constant, so the published site uses the proxy whichever way the workflow variable is set.
3. WHEN the constant is set THE marked blocks SHALL say that the proxy is deployed, that the published site uses it, and that the manual step is the fallback for a lesson the proxy cannot deliver. `proxy/README.md` SHALL keep the steps for someone who deploys their own Worker (and use the variable name of 58.1).
4. `proxy/README.md` SHALL state what the Worker fetches, its limit per minute, what it caches and what it keeps about visitors, each from `proxy/src/handler.ts` and `proxy/src/worker.ts`, and SHALL say where the code can't speak for the platform (Cloudflare's own logs). A test SHALL compare the numbers in that text with the exported constants.
5. THE documents SHALL state any fact about the deployed Worker that was observed rather than read from source (for example the `Access-Control-Allow-Origin` header it answers with) as an observation with its date.
6. `README.md` and `docs/submission.md` SHALL hold an outside observation of the deployed proxy (one worksheet of 14 embeds under CC BY-SA 4.0, Chromium, one run: "Recover all" read 14 of 14 with 0 failed in about 75 s; the only requests outside the page's origin were 14 answers from the Worker, all 200; in the Runner 10 of 14 finished, 4 are display or sensor loops that run by design, none stopped with an error; an address outside the archive answered 403) labelled as an outside observation and kept apart from figures a script in the repository reproduces.
7. A script, `npm run verify:deployed` (`tests/e2e/verify-deployed-proxy.ts`), SHALL reproduce the part that doesn't depend on that worksheet: against the deployed address, with a seeded sample of 14 `python` embeds from the shipped index, it SHALL run "Recover all" in Chromium and report how many were read, how many failed, the elapsed time, and the origins of the requests the page made outside its own origin with their statuses; and it SHALL send one address outside the archive and one archived-image address directly and report the statuses. It SHALL print counts and statuses only and write no lesson text anywhere. It SHALL NOT run the lessons in the Runner, and the documents SHALL say so.
8. `docs/submission.md` SHALL write the live address from `LIVE_URL` in `core/src/product.ts` through a marked block (`<!-- live-url -->`) written by `npm run build:docs`, as `README.md` does. A test SHALL fail when either differs from `LIVE_URL`.
9. THE first screen of `README.md` SHALL say what the page does and give the steps to try it, which SHALL take one press and need no archive request by hand ("Bring back a real worksheet", Requirement 59; the bundled demonstration is its fallback). `README.md`, `docs/submission.md` and `docs/kiro-usage.md` SHALL hold no commit identifier, and no count of sessions or commits; a test SHALL fail when one appears.
10. THE note beside the paste box (Requirement 25.7) SHALL, in a build with a proxy address, keep its sentence that the live check is the only third-party request before a lesson is recovered, and SHALL add that recovering a lesson asks the proxy at its origin, which fetches the capture from the Internet Archive and receives the capture address and the visitor's IP address, and that the manual step is available. A build with no proxy address SHALL show the note unchanged. A unit test SHALL cover both states.
11. A build SHALL be able to have no proxy while the constant is set: `VITE_PROXY_URL=none` makes `resolveProxyUrl` return `undefined` (and no proxy origin in the Content-Security-Policy). `scripts/check-proxy-url.ts` SHALL refuse `none`, so the published site can't be built that way by the workflow. The browser checks that need the manual-only build (`verify-worksheet.ts` part 1, `verify-app.ts`, the Playwright check) SHALL build with it.
12. `docs/kiro-usage.md` SHALL describe this session: what the spec caught, what it missed, each place the source corrected the brief, and what stays unverified.

### Requirement 59: The first screen brings a real worksheet back

**User Story:** As a visitor who has been told nothing, I want one press to show a real dead lesson coming back and running, so that I see what the page does before I read anything.

#### Acceptance Criteria

1. BEFORE any action THE first screen SHALL show at 1440x810 and at 390x844 under 80 visible words in the viewport, one primary action ("Bring back a real worksheet"), and one control that opens the paste box ("Paste your own embeds"). THE counts by type, the sentences about checks and samples, and "What to expect" SHALL sit below the first screen or behind a control. THE page SHALL NOT state how many dead embeds are recoverable (Requirement 26).
2. `core/src/worksheet-sample.ts` SHALL hold the addresses of the 14 embeds of the Raspberry Pi Foundation Sense HAT worksheets and their attribution (author, licence CC BY-SA 4.0, source addresses), and nothing else from them: no lesson text, no title text, no worksheet prose. A test SHALL fail when a file there holds more than addresses and attribution.
3. WHEN the action is pressed THE page SHALL look the 14 addresses up in the shipped index like pasted ones, show each embed as a dead frame (struck address, "no signal") and bring them back one at a time through the Requirement 56 queue: dead, capture found with its date, fetching, read, or failed with the reason. THE fetch SHALL be the proxy's, at press time.
4. THE first embed read SHALL open in the first-screen frame and run without a second press. THE sample SHALL order its Sense HAT random-sparkles lesson first. Each other embed read SHALL open by pressing its frame.
5. AT the end THE page SHALL show the block of replacements and the rewritten worksheet document of Requirement 56.3, built from the 14 addresses, and the attribution.
6. IF the build has no proxy, or the first embed fails (no copy, timeout, refusal, unreadable capture), THEN THE page SHALL stop the real run, start the bundled demonstration (Requirement 30) and say in words which one is showing and why: the real worksheet couldn't be read, so the demonstration lesson written for this project is shown. A control SHALL offer the real worksheet again. A frame that fails later keeps its failed state and reason.
7. THE bundled demonstration SHALL keep its label (Requirement 30.2) and SHALL stay one control away ("Watch the bundled demonstration").
8. THE state of each embed SHALL be a word, never colour alone, and the progress SHALL be announced to a live region. Under `prefers-reduced-motion: reduce` there SHALL be no animation.

### Requirement 60: Two stages, shown with their evidence

**User Story:** As a judge, I want to see that finding a capture and running the lesson in it are two pieces of work, so that the page doesn't read as an archive lookup.

#### Acceptance Criteria

1. FOR each lesson read, THE lesson panel SHALL show a compact "How it came back" card in two groups. Group "Capture found": the capture date, the capture address and the files read (names and sizes). Group "Lesson run again": the Python engine chosen and the reason (the Engine_Table entry that decided it, or the type's default and why), the language rules applied, what ran it (the Sense HAT emulator, the turtle canvas, the Processing canvas, text output, or the sandboxed web page frame), and the replacement's length against the link limit.
2. `core/src/recovery-facts.ts` (pure) SHALL build the card from the entry, the lesson, the classification and the fragment. A test SHALL check each row against the sources it reads (`fidelity.ts`, `language-rules.ts`, `fragment.ts`) for the sparkles-shape lesson, a turtle lesson that needs the fork, an f-string lesson that needs the stock engine, and a `python3` lesson.
3. FOR the bundled demonstration THE card SHALL be shown with the demonstration label and no archive address.
4. THE page SHALL show one demonstration that running a found lesson is work of its own: the orientation lesson of the sample (the lit pixel follows Yaw) answers the emulator's orientation controls. A browser check (`npm run verify:first-run`) SHALL set Yaw in the emulator and compare the lit pixels before and after, and the page SHALL say the values are emulated.
5. THE page SHALL offer the same lesson on both Python engines side by side, and only for a lesson of the sample that was observed to differ: lesson `89715091e4` stops on stock Skulpt 1.2.0 (`TypeError: a float is required`, line 7) and finishes on Trinket's fork 0.11.1.34 (`npm run audit:lesson` on the 14 lessons of the sample, headless Chromium, 4 December 2026; 11 of the 14 ended the same way on both engines, 2 ended differently, and 1 more finished on both but printed `0.0` on stock and `0` on the fork, which Requirement 62.6 settles). Each column SHALL load the lesson into a runner forced to one engine and SHALL write only what that runner reports. THE check `npm run verify:first-run` SHALL read the output of each column. The Engine_Table rows stay the evidence for the other constructs and are labelled as fixtures.

### Requirement 61: Measure the first screen

#### Acceptance Criteria

1. `tests/e2e/verify-first-run.ts` (`npm run verify:first-run`) SHALL open the built page at 1440x810 and 390x844 and report: the visible words in the first viewport, the number of actions (presses and keystrokes) and the seconds from load to a recovered lesson running, and the words of the first viewport after the press.
2. THE script SHALL fail when the first viewport holds 80 words or more, when more than one action is needed, or when no recovered lesson runs.
3. THE script SHALL take `--legacy --dist <folder>` and measure the same figures on a build of the page before this change (commit cc70e0b, built outside the tree: 227 words at 1440x810, 3 actions). It SHALL use the deployed proxy and the live archive, and SHALL run the fallback (Requirement 59.6) with the proxy refused, the two-engine comparison (Requirement 60.5) and the orientation lesson (Requirement 60.4).
4. THE script SHALL check the visible text it read with the wording rules (Requirement 38.8).
5. THE seconds are figures from one run on one machine against a live service. Documents SHALL give them with that scope.

### Requirement 62: The result and its two stages are in view after the press

**User Story:** As a visitor who presses once and doesn't scroll, I want to see the lesson running and how it came back, so that the first press shows the whole idea.

#### Acceptance Criteria

1. AFTER the press, at 1440x810 and at 390x844, THE running result (the LED matrix, the canvas, or the output) SHALL be fully inside the viewport. At 1440x810 the joystick SHALL be inside it too. On a screen narrower than 44 rem the runner SHALL put a drawing result ahead of the code, and a text-only result ahead of the code as well. The order in the page SHALL be the order on screen: status, progress, strip, actions, result, then the 14 frames. `npm run verify:first-run` SHALL measure the box of the matrix against the viewport at both sizes, and that lit pixels (above zero) appear within 10 seconds of the lesson running.
2. NEXT to the running lesson THE page SHALL show a strip of four steps built from the facts of that lesson: `Found: capture of <day month year> on the Internet Archive`, `Read: <n> file(s)`, `Running: <engine> + <emulator or canvas>`, `Replacement: <n> characters`. `core/src/recovery-facts.ts` (`describeStrip`) SHALL build it from the same inputs as the card, so the replacement size is the card's. A button "Full card" SHALL bring the full card into view. At 390 px the strip sits above the result. A test SHALL check each step for a Sense HAT lesson, a turtle lesson on the stock engine, a lesson that isn't run here, a lesson over the link limit and the demonstration.
3. THE paragraph that named the orientation lesson and the two-engine lesson by ID SHALL be replaced by two buttons next to the result, each doing one thing in one press. "Tilt the board" opens the orientation lesson, runs it, and sets Yaw to 90 and then to 200 through a runner command (`tilt`, whole degrees 0 to 359, validated), and the page says the values are emulated. "Run on both engines" mounts the lesson that stops on stock Skulpt and finishes on the fork, both columns side by side with their outcomes in view. Each button is disabled until its lesson has been read, and the page says so in one short line. `npm run verify:first-run` SHALL press each once and check the Yaw field, the lit pixels, the two outcomes and their position in the viewport.
4. A lesson heading that is empty or has no letter in it (a bare number) SHALL read `Lesson <id>, titled "<title>" by its author` or `Lesson <id>, with no title from its author`, built only from the stored title and the ID of the capture address (`core/src/lesson-title.ts`). A title with a letter SHALL show unchanged. The stored title in the replacement link SHALL stay as the author wrote it.
5. WHILE the frames come back THE page SHALL show a count ("4 of 14 back.") and a bar (`progress`), and the status sentence SHALL stay under 30 words. The wording test SHALL stay at zero uncontracted negatives.
6. A finding left open by Requirement 60.5 SHALL be settled by the sources: on lesson `c2009c972b`, which prints `"pitch {0} roll {1} yaw {2}".format(...)` of three zero values, stock Skulpt 1.2.0 prints `0.0` and the fork 0.11.1.34 prints `0`. `"{0}".format(0.0)` prints `0` on the fork and `0.0` on stock with no Sense HAT involved, so the difference is the fork's own `str.format`, and the fork is the engine of Trinket's published component list. The engine rule stays. `docs/runtime-fidelity.md` SHALL say so and what stays unverified.
7. `README.md` ("Try it"), `docs/submission.md`, `docs/kiro-usage.md` and the screenshots SHALL be updated for this requirement.


## Non-Goals

- The App doesn't promise that any given embed can be recovered. It states what it found for each embed, and says nothing about embeds in general.
- The App does not provide accounts, saved lesson storage, sharing services or classroom management.
- The App does not use analytics, tracking or any language-model call at runtime.
- The App does not recreate Trinket's editor, courses, assignments or account data.
- The App does not claim that `python3` lessons or any other lesson behave as they did on Trinket.
- The App does not run the Trinket types `glowscript`, `blocks`, `pygame`, `music`, `java` and `R`; it reads their lessons and offers the files, and says they are not run here. It runs `html` in a sandboxed frame (Requirement 49) and does not promise it looks as it did on Trinket.
- The App does not fetch from the CDX endpoint at runtime.
- The App does not store or redistribute other people's lesson code in the repository.