# quest-game-reports (private)

Field reports of Quest Game playthroughs (D-089). The players' phones write them to Firestore
(`quest-game-city`, collection `testReports`); the workflow **Test reports** reads them with a read-only account and
saves each playthrough here: `reports/<day>/<time>-<game>-<player>-<id>.md` and `.kml`, list — `reports/INDEX.md`.

**Private on purpose:** the reports contain the testers' routes (often near their homes). Never copy them to the public
`quest-game` repository, dev-hub letters or news — only conclusions without coordinates.

Read now: Actions → Test reports → Run workflow (or the developer changes `.github/read-request.json`).

One-time setup (owner, Google Cloud Shell of project `quest-game-city`) — lets this repository use the existing
read-only reader `qg-reader`:

```
gcloud iam service-accounts add-iam-policy-binding qg-reader@quest-game-city.iam.gserviceaccount.com --project=quest-game-city --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/523294955283/locations/global/workloadIdentityPools/github/attribute.repository/yashynvalerii-dev/quest-game-reports"
```
