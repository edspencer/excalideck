# The deck library for a home server: every deck in /decks, on port 5190. It has no login.
# website/src/content/docs/home-server.md says how to run it.
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm pack --pack-destination /tmp && mv /tmp/excalideck-*.tgz /tmp/excalideck.tgz

FROM node:22-alpine
COPY --from=build /tmp/excalideck.tgz /tmp/
RUN npm install -g /tmp/excalideck.tgz && rm -r /tmp/excalideck.tgz /root/.npm && mkdir /decks && chown node:node /decks
# Its home holds only runtime.json here, so it needn't outlive the container; /tmp is writable by whichever user it runs as.
ENV EXCALIDECK_IN_DOCKER=1 EXCALIDECK_HOME=/tmp/excalideck
USER node
EXPOSE 5190
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["node", "-e", "fetch('http://127.0.0.1:5190/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["excalideck"]
CMD ["library", "/decks", "--host", "0.0.0.0"]
