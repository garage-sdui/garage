# One image for the platform's Node services (gateway, subgraph registry, identity, flags);
# the compose file in the stack repo runs it with a different command each time.
FROM node:24-alpine
ARG NPM_REGISTRY=http://host.docker.internal:4873/
# A network that inspects HTTPS (a company proxy): its root certificate comes in as a build secret.
ARG EXTRA_CA=none
RUN --mount=type=secret,id=extra_ca,required=false \
  if [ -s /run/secrets/extra_ca ]; then cat /run/secrets/extra_ca >> /etc/ssl/certs/ca-certificates.crt; fi
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
WORKDIR /repo
RUN npm install -g --registry "$NPM_REGISTRY" pnpm@12.26.0
COPY . .
# The company npm registry (locally a container) holds the @garage packages.
RUN printf 'registry=%s\n@garage:registry=%s\n' "$NPM_REGISTRY" "$NPM_REGISTRY" > .npmrc \
  && pnpm install --frozen-lockfile \
  && pnpm -r run build
ENV NODE_ENV=production
RUN mkdir -p /data && chown node:node /data
USER node
