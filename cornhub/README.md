# CornHub

An April Fools' Day library for Ether. It holds the corn videos of
[cornhub.website](https://cornhub.website), a safe-for-work parody site, and streams them
straight from the site's video host in up to 4K. Titles, uploaders ("models"), thumbnails,
upload dates, views, likes, dislikes and comment counts come from the site.

The manifest gives the library a schedule (`library.when`: April 1 every year, server local
time). Ether shows it in every app only on that day, the way Seasonal Themes shows its
collections only on their dates. Ether keeps syncing it the rest of the year (the library's
Sync button, or every 6 hours), so it is full the moment it opens. The plugin also checks the
date before playing, so an Ether that predates `library.when` lists it all year but plays it
only on April 1.

**Preferred quality** picks where playback starts; lower qualities are tried next, then higher
ones. The video host does not answer byte ranges, so Ether downloads each video whole before
it plays (they are 2 to 35 MB).
