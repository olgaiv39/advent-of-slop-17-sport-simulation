# Docker

Use Docker Engine or Docker Desktop with BuildKit and Docker Compose v2.22 or later. Native [development](development.md) uses the same Node 26.12.1 and pnpm 11.5.2 versions.

## Run the production image

```sh
docker compose up --build
```

Open [http://localhost:8117/](http://localhost:8117/). The host port binds to 127.0.0.1. Use `PORT=9000 docker compose up --build` to change it. The container listens on port 8080. Check health with `docker compose ps` or `curl -fsS http://localhost:8117/healthz`.

The image serves the production bundle through unprivileged Nginx with a read-only filesystem and a writable temporary filesystem at `/tmp`. The container serves the app at the origin root. Existing hash and query navigation works on refresh. Missing paths return HTTP 404. Vite fingerprinted assets are cached long term.

Set `DOCKER_SITE_URL=https://example.com docker compose up --build` to set the public URL in metadata for a separate deployment. The default preserves this project's GitHub Pages URL. A different public subpath requires corresponding routing on the host. Pages continues using its own workflow.

## Develop with Vite

```sh
docker compose --profile dev up --build dev
docker compose --profile dev up --build --watch dev
```

The first command launches Vite at [http://localhost:5173/](http://localhost:5173/). Add `--watch` to sync source edits into the container and enable hot module replacement. Compose Watch is the development source sync on macOS and Linux. Dependencies stay inside the image. No container writes into the host checkout. Set `DEV_PORT` to override the host port. Use `VITE_POLLING=true` only if synced edits arrive but Vite misses changes. After changing build inputs or switching branches, rebuild the image.

## Validate

```sh
docker compose run --rm test
```

This builds and verifies the production bundle. The test service runs without networking after the image build.
- `pnpm run test`

GitHub Actions also checks the running server, response headers, missing assets and the browser at its container URL. Browser automation stays on the runner.

## Stop, rebuild and troubleshoot

Run `docker compose down` to stop services. Run `docker compose build web` to rebuild production. A port conflict can be resolved by setting `PORT` or `DEV_PORT`. Check `docker compose logs web` and `docker compose ps` if startup fails. The initial build downloads base layers and dependencies. Prefer building one project at a time on memory-constrained machines.

The base images provide Linux amd64 and arm64 variants. Default CI runs natively on Linux amd64. Use the manual Docker workflow's arm64 input to test on a native Linux arm64 runner. The rollout register records which architecture ran. Local Intel Mac and Apple Silicon runtime timings require their own measurements.
