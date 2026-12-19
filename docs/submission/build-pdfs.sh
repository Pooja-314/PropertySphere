#!/usr/bin/env sh
# Renders the submission Markdown to PDF with pandoc + headless Chrome. Usage: CHROME=google-chrome ./build-pdfs.sh
set -eu
cd "$(dirname "$0")"
DOCS="$(cd .. && pwd)"
for f in PropertySphere_Project_Overview_and_Demonstration_Guide PropertySphere_Software_Architecture_and_Technical_Implementation; do
  pandoc "$f.md" -s --toc --toc-depth=2 --css print.css --metadata toc-title="Contents" -o "/tmp/$f.html"
  sed -i "s#src=\"\.\./#src=\"file://$DOCS/#g; s#src=\"screenshots/#src=\"file://$DOCS/submission/screenshots/#g; s#href=\"print.css\"#href=\"file://$DOCS/submission/print.css\"#" "/tmp/$f.html"
  "${CHROME:-google-chrome}" --headless=new --no-sandbox --disable-gpu --no-pdf-header-footer --allow-file-access-from-files --print-to-pdf="$f.pdf" "file:///tmp/$f.html" 2>/dev/null
done
