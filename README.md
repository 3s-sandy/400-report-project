# Customer Center Dashboard

This repository is ready to publish the dashboard with GitHub Pages.

## Included files

- index.html: dashboard entry page
- dashboard-editor.js: visual editor and Supabase save/load logic
- dashboard-editor-shared-config.js: shared Supabase config
- dashboard-editor-config.js: page-specific dashboard config
- .nojekyll: keeps GitHub Pages from processing the site with Jekyll
- publish.ps1: helper script for init, commit, and push

## Publish to GitHub Pages

1. Create an empty GitHub repository.
2. Copy all files from this folder into that repository root.
3. Run ./publish.ps1 -RepoUrl <your-repo-url>.
4. In GitHub, open Settings > Pages.
5. Choose Deploy from a branch.
6. Select main and / (root).

Your Pages URL will usually be:

https://<github-user>.github.io/<repo-name>/

## Data source

This dashboard is still connected to Supabase:

- project URL: https://votcwhpxnnfzuakojvun.supabase.co
- table: dashboard_documents
- slug: customer-center-feb-report

## Notes

- The publishable key is meant to be public in frontend code.
- The current table policies are convenient for internal use, but not ideal for a public production site.
- If you make later monthly dashboards, duplicate this repo and only change dashboard-editor-config.js.
