# syntax=docker/dockerfile:1
#
# One image per service, from this one file (docs/plan.md, section 10.1):
#
#   docker build --build-arg SERVICE=order-service -t shopflow/order-service .
#
# The image runs the service (`node dist/main.js`, the default command) and
# its migration Job (`node dist/migrate.js`).

ARG NODE_IMAGE=node:24.22.3-alpine

# Production dependencies only. The build bundles the apps' own code but
# imports packages from node_modules at run time.
FROM ${NODE_IMAGE} AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: `prepare` installs the git hooks, which an image has no use for.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# Runs on the builder's own platform: its output is plain JavaScript, so an
# arm64 image built on an amd64 runner needs no slow emulated build.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
ARG SERVICE
RUN test -n "${SERVICE}" || (echo 'Pass --build-arg SERVICE=<service>' && exit 1)
RUN npx nest build "${SERVICE}"

FROM ${NODE_IMAGE} AS runtime
ARG SERVICE
ENV NODE_ENV=production \
    PORT=3000 \
    SERVICE=${SERVICE}
WORKDIR /app
# package.json says "type": "module", which the bundles need.
COPY --chown=node:node package.json ./
COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
# main.js, migrate.js and any workers/ next to them.
COPY --from=build --chown=node:node /app/dist/apps/${SERVICE} ./dist
# The one folder the service may write to (the payment service's invoices). A
# volume mounted here starts with this owner, so the node user can write to it.
RUN mkdir var && chown node:node var
# The node user (uid 1000) of the official image, never root.
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health/live" || exit 1
CMD ["node", "dist/main.js"]
