FROM node:24-alpine
ARG NPM_REGISTRY=http://host.docker.internal:4873/
# A network that inspects HTTPS (a company proxy): its root certificate comes in as a build secret.
ARG EXTRA_CA=none
RUN --mount=type=secret,id=extra_ca,required=false \
  if [ -s /run/secrets/extra_ca ]; then cat /run/secrets/extra_ca >> /etc/ssl/certs/ca-certificates.crt; fi
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
WORKDIR /app
COPY package.json package-lock.json ./
# The company npm registry (locally a container) holds the @garage packages.
# It is also the default registry, which serves the public packages too (it keeps a copy), and the lock file's
# addresses are read against it.
RUN printf 'registry=%s\nreplace-registry-host=always\n' "$NPM_REGISTRY" > .npmrc \
  && npm ci --no-audit --no-fund
COPY . .
RUN npx tsc -p tsconfig.json
ENV NODE_ENV=production
USER node
