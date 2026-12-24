FROM node:26.12.1-bookworm-slim@sha256:88e480776c6149ff1d098cd304f44bf18057fb5d284a3329b78162d29821e28c AS base
ENV PNPM_HOME=/pnpm
ENV PATH="/pnpm:${PATH}"
WORKDIR /workspace
RUN npm install --global --no-audit --no-fund pnpm@11.5.2 \
    && mkdir -p /pnpm/store \
    && chown -R node:node /workspace /pnpm

FROM base AS dependencies
COPY --chown=node:node .nvmrc package.json pnpm-lock.yaml pnpm-workspace.yaml ./
USER node
RUN --mount=type=cache,target=/pnpm/store,uid=1000,gid=1000,sharing=locked \
    test "$(node --version)" = "v$(cat .nvmrc)" \
    && test "pnpm@$(pnpm --version)" = "$(node -p "require('./package.json').packageManager")" \
    && pnpm install --frozen-lockfile --store-dir /pnpm/store

FROM dependencies AS development
COPY --chown=node:node . .
ENV VITE_SITE_URL=https://olgaiv39.github.io/advent-of-slop-17-sport-simulation
EXPOSE 5173
CMD ["pnpm", "dev", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]

FROM dependencies AS build
COPY --chown=node:node . .
ARG VITE_SITE_URL=https://olgaiv39.github.io/advent-of-slop-17-sport-simulation
ARG BUILD_REVISION=0000000000000000000000000000000000000000
ENV VITE_SITE_URL=${VITE_SITE_URL} BUILD_REVISION=${BUILD_REVISION}
RUN pnpm build && node scripts/verify-site.mjs build "$VITE_SITE_URL" "$BUILD_REVISION"

FROM build AS test
CMD ["sh", "docker/test.sh"]


FROM nginx/nginx-unprivileged:1.30.9-alpine@sha256:b21a4fb0c5ab736b3f6f6f268d1b99880a1e5b3d45bab58791280ec317aaa25d AS production
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /workspace/dist/ /srv/site/
USER 101:101
EXPOSE 8080
STOPSIGNAL SIGQUIT
HEALTHCHECK --interval=2s --timeout=2s --start-period=2s --retries=8 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
