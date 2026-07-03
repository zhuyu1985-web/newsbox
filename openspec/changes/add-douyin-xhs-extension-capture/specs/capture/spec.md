## ADDED Requirements

### Requirement: Capture Douyin and Xiaohongshu videos via the browser extension
The browser extension SHALL detect when the active tab is a Douyin or Xiaohongshu video page and capture a downloadable (non-`blob:`) video source together with available metadata (title, author, cover image, duration) so the page can be saved as a video note through the existing video save flow.

#### Scenario: Save a Douyin video
- **WHEN** the user opens the extension on a Douyin video page (`douyin.com/video/...` or a Douyin note page that contains a video)
- **THEN** the extension resolves the playable video source and metadata from the page's injected state and presents the video save flow (not the generic article flow)

#### Scenario: Save a Xiaohongshu video note
- **WHEN** the user opens the extension on a Xiaohongshu note whose content form is video
- **THEN** the extension resolves the playable video source and metadata and presents the video save flow

#### Scenario: Video source cannot be resolved
- **WHEN** the platform's injected state is unavailable, requires login, or does not contain a usable video source
- **THEN** the extension surfaces a clear, actionable error and does not create a broken or empty video note

### Requirement: Capture Douyin and Xiaohongshu image-text posts via the browser extension
The browser extension SHALL detect Douyin image-text notes (图文) and Xiaohongshu image-text notes and extract the caption text plus every post image into article content, saved through the existing article save flow.

#### Scenario: Save a Douyin image-text note
- **WHEN** the user opens the extension on a Douyin image-text note (`douyin.com/note/...` without a video)
- **THEN** the extension extracts the caption and all post images into article content and presents the article save flow

#### Scenario: Save a Xiaohongshu image-text note
- **WHEN** the user opens the extension on a Xiaohongshu note whose content form is image-text
- **THEN** the extension extracts the caption and all post images into article content and presents the article save flow

#### Scenario: Post images bypass hotlink protection
- **WHEN** image-text content is extracted from either platform
- **THEN** every extracted image is rendered with a no-referrer policy so hotlink-protected images still load in the reader

#### Scenario: Platform extractor cannot parse the post
- **WHEN** a platform-specific image-text extractor cannot parse the page's injected state
- **THEN** the extension falls back to generic page content extraction rather than failing the save

### Requirement: Route ambiguous platform pages to the correct capture form
For platforms where the URL alone does not indicate the content form (e.g., Xiaohongshu `/explore/{id}`), the browser extension SHALL inspect the page's embedded state to decide whether the content is a video or an image-text post and route to the matching capture flow.

#### Scenario: Ambiguous URL resolves to video
- **WHEN** the active tab's URL does not distinguish video from image-text and the embedded state indicates a video
- **THEN** the extension routes to the video save flow

#### Scenario: Ambiguous URL resolves to image-text
- **WHEN** the active tab's URL does not distinguish video from image-text and the embedded state indicates an image-text post
- **THEN** the extension routes to the article save flow
