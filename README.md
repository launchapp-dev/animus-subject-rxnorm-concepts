# animus-subject-rxnorm-concepts

Animus subject backend for RxNorm concepts from the NLM RxNav REST API.

The plugin queries RxNorm drug-name matches, maps concepts into Animus subjects, and supports local filtering by status, assignee, labels, update time, term type, suppress flag, and text query.

## Configuration

All settings are optional.

| Environment variable | Description |
| --- | --- |
| `RXNORM_SEARCH` | RxNorm drug-name search. Defaults to `aspirin`. |
| `RXNORM_TTY` | Local term-type filter, such as `IN`, `BN`, `SCD`, `SBD`, `BPCK`, or `GPCK`. |
| `RXNORM_SUPPRESS` | Local suppress flag filter, such as `N`, `E`, `O`, or `Y`. |
| `RXNORM_API_URL` | API base URL. Defaults to `https://rxnav.nlm.nih.gov/REST`. |
| `RXNORM_LOCAL_QUERY` | Local text query applied after fetch. |
| `RXNORM_LIMIT` | Maximum concepts to fetch, 1-250. Defaults to `50`. |

## Development

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run manifest
```

## Install

```bash
animus plugin install launchapp-dev/animus-subject-rxnorm-concepts
```
