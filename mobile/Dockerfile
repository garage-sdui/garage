FROM node:24-alpine AS build
ARG NPM_REGISTRY=http://host.docker.internal:4873/
WORKDIR /app
COPY package.json package-lock.json ./
# The company npm registry (locally a container) holds the @garage packages. It is also the default registry,
# and the lock file's addresses are read against it.
RUN printf 'registry=%s\nreplace-registry-host=always\n' "$NPM_REGISTRY" > .npmrc \
  && npm ci --no-audit --no-fund
COPY . .
# The browser asks the gateway and the sign-in service at these addresses: the ones the person types.
ENV EXPO_PUBLIC_GATEWAY_URL=http://127.0.0.1:5400/graphql EXPO_PUBLIC_IDENTITY_URL=http://127.0.0.1:5430
RUN node scripts/export-web.mjs dist-web

FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/dist-web ./dist-web
COPY scripts/serve.mjs ./serve.mjs
USER node
CMD ["node", "serve.mjs", "dist-web"]
