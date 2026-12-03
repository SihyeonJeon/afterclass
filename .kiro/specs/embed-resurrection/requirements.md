# Requirements Document

## Introduction

Trinket (trinket.io) shut down on 31 August 2026. Lesson pages, course sites and open textbooks still contain iframes pointing at `https://trinket.io/embed/<type>/<id>`, and those iframes are dead. Embed Resurrection is a static web app that takes a dead embed URL, a bare Trinket ID, or a block of page text containing several embeds. For each reference it checks a prebuilt index of Internet Archive Wayback captures, recovers the lesson from the capture when one exists, runs the lesson in the browser, and produces a server-free replacement that a teacher can paste where the iframe was.

Context (measured or unknown, not a guarantee):
- Measured: in a random sample of embeds found in public GitHub files, 9 of 41 (22 %) had an HTTP-200 capture, and all 9 contained the lesson object. Most dead embeds cannot be recovered.
- Measured: a GitHub code search on 3 December 2026 found 4,536 public files containing `trinket.io/embed/python`.
- Measured: one recovered lesson ran offline with Skulpt 1.2.0 and its printed output matched CPython exactly. That is one lesson.
- Unknown: how many of the 4,536 files point to distinct embeds, how many of those embeds are captured, and the fidelity of `python3` lessons in a browser runtime.

The requirements below do not assume any of the unknown figures.

## Glossary

- **App**: The Embed Resurrection static web app, including the paste interface, results list, runner and report.
- **Embed_Reference**: A single occurrence of a Trinket embed in pasted text, consisting of a type segment and an ID, and optionally the original URL and its query string.
- **Trinket_ID**: A hexadecimal identifier of 10 or 12 characters (`[0-9a-f]`) that names one trinket.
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
- **Code_Variant**: How the `code` string holds the lesson. Variant A: the single source file as plain text (`main.py` for `python`). Variant B: a string that, after HTML-entity decoding, is a JSON array of `{ "name": string, "content": string }` objects.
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

## Requirements

### Requirement 1: Find embed references in pasted text

**User Story:** As a teacher, I want to paste a URL, an ID or a whole page of text and have every Trinket embed found, so that I do not have to pick embeds out by hand.

#### Acceptance Criteria

1. WHEN pasted text contains a URL of the form `http(s)://trinket.io/embed/<Type_Segment>/<Trinket_ID>`, THE Reference_Parser SHALL return an Embed_Reference with that Type_Segment and Trinket_ID.
2. WHEN a URL in pasted text carries a query string or a fragment after the Trinket_ID, THE Reference_Parser SHALL return the same Type_Segment and Trinket_ID as for the URL without them.
3. WHEN a URL in pasted text uses the scheme `http` or the scheme `https`, THE Reference_Parser SHALL treat both as the same embed.
4. WHEN pasted text consists of a bare Trinket_ID of exactly 10 or exactly 12 hexadecimal characters, THE Reference_Parser SHALL return an Embed_Reference with that Trinket_ID and an unspecified Type_Segment.
5. WHEN pasted text contains several embeds, THE Reference_Parser SHALL return one Embed_Reference per distinct Type_Segment and Trinket_ID pair, in order of first appearance.
6. WHEN the same Type_Segment and Trinket_ID pair appears more than once in pasted text, THE Reference_Parser SHALL return one Embed_Reference for that pair and record the number of occurrences.
7. WHEN pasted text contains HTML iframe markup or Markdown link syntax around an embed URL, THE Reference_Parser SHALL return the embed URL without the surrounding markup characters.
8. WHEN the Type_Segment is one of `python`, `python3`, `html`, `glowscript`, `blocks`, `pygame`, `music`, `java` or `R`, THE Reference_Parser SHALL return the Type_Segment unchanged.
9. IF the Type_Segment in an embed URL is not one of the recognized values, THEN THE Reference_Parser SHALL return the Embed_Reference with the Type_Segment marked `unrecognized` and the original segment text preserved.
10. IF pasted text contains no Embed_Reference, THEN THE Reference_Parser SHALL return an empty list.
11. IF a hexadecimal run in pasted text has a length other than 10 or 12 characters or is part of a longer alphanumeric word, THEN THE Reference_Parser SHALL not return that run as a bare Trinket_ID.
12. FOR ALL arbitrary input strings, THE Reference_Parser SHALL return a result without throwing an error.
13. FOR ALL lists of valid Embed_References, formatting the list into text and parsing the text SHALL return an equivalent list (round-trip property).

### Requirement 2: Look up each reference in the capture index

**User Story:** As a teacher, I want to see right away which embeds have an archived copy, so that I know which ones can be revived.

#### Acceptance Criteria

1. WHEN the Index_Lookup resolves an Embed_Reference, THE Index_Lookup SHALL assign exactly one Reference_Status from `recoverable`, `not captured` and `lookup unavailable`.
2. WHEN the Capture_Index contains an entry for the Trinket_ID, THE Index_Lookup SHALL assign the Reference_Status `recoverable` and return the type, the newest capture timestamp and the original URL from that entry.
3. WHEN the Capture_Index manifest and the shard for the Trinket_ID prefix both load and the shard has no entry for the Trinket_ID, THE Index_Lookup SHALL assign the Reference_Status `not captured`.
4. IF the Capture_Index manifest fails to load, THEN THE Index_Lookup SHALL assign the Reference_Status `lookup unavailable` to every Embed_Reference that needs that manifest.
5. IF the shard needed for a Trinket_ID prefix fails to load, THEN THE Index_Lookup SHALL assign the Reference_Status `lookup unavailable` to the Embed_References with that prefix and SHALL continue to resolve Embed_References whose shards loaded.
6. WHEN an Embed_Reference has an unspecified Type_Segment and the Capture_Index entry names a type, THE Index_Lookup SHALL use the type from the entry.
7. IF the Type_Segment of an Embed_Reference differs from the type in the Capture_Index entry for the same Trinket_ID, THEN THE Index_Lookup SHALL assign the Reference_Status `not captured`.
8. THE App SHALL display the Reference_Status of each Embed_Reference as text and not by colour alone.
9. THE App SHALL display for each `not captured` Embed_Reference a plain statement that no archived copy was found and that the lesson cannot be recovered by the App.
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
9. THE Extractor SHALL decide the Code_Variant by first attempting variant B strictly (HTML-entity decode the `code` string, `JSON.parse`, require a non-empty array in which every element has string `name` and string `content`) and, when that fails for any reason, SHALL use variant A with the `code` text untouched as the content of one file. For lang `python` and `python3` that file is named `main.py`.
10. WHEN the Code_Variant is A, THE Extractor SHALL return the `code` text exactly as written, including text such as `&lt;`, `&quot;` and `&#39;`, which is lesson source and SHALL not be decoded.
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
2. WHEN all Embed_References in a paste have been processed, THE Batch_Report SHALL show a summary of the form "X of Y revived", where Y is the number of distinct Embed_References and X is the number whose Lesson was extracted successfully.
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

1. THE IA_Client SHALL send a `User-Agent` header that names the project and contains the contact URL read from the Config.
2. IF the Config has no contact URL, THEN THE IA_Client SHALL stop before sending any request and report that the contact URL is missing.
3. THE IA_Client SHALL have at most 2 requests in flight at any time.
4. IF a request returns HTTP status 503 or 504, THEN THE IA_Client SHALL retry the request after an exponentially increasing delay, up to a fixed maximum number of retries.
5. IF the retry maximum is reached, THEN THE IA_Client SHALL report the failing URL and the last status and SHALL not retry again.
6. THE IA_Client SHALL set a request timeout of at least 120 seconds for CDX requests.
7. WHEN the IA_Client receives a successful response, THE IA_Client SHALL write the response to the disk cache under `scripts/.cache/` keyed by the request URL.
8. WHEN the IA_Client is asked for a URL that is already in the disk cache, THE IA_Client SHALL return the cached response and SHALL not send a request.
9. THE Fetch_Proxy SHALL send the same `User-Agent` header and SHALL apply the same limit of 2 requests in flight and the same retry rules for 503 and 504.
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

## Non-Goals

- The App does not promise that any given embed can be recovered. Most dead embeds have no capture, and the App states this per embed.
- The App does not provide accounts, saved lesson storage, sharing services or classroom management.
- The App does not use analytics, tracking or any language-model call at runtime.
- The App does not recreate Trinket's editor, courses, assignments or account data.
- The App does not claim that `python3` lessons or any other lesson behave as they did on Trinket.
- The App does not run non-Python Trinket types (`html`, `glowscript`, `blocks`, `pygame`, `music`, `java`, `R`); it recognizes them and reports them as unsupported.
- The App does not fetch from the CDX endpoint at runtime.
- The App does not store or redistribute other people's lesson code in the repository.
