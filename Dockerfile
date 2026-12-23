FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 RUNBOOK_DATA_DIR=/data
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server ./server
COPY --from=build /app/starter-documents ./starter-documents
COPY --from=build /app/documents ./documents
COPY --from=build /app/web/dist ./web/dist
# OpenShift runs the container as a random user in group 0.
RUN mkdir -p /data && chgrp -R 0 /data && chmod -R g=u /data
USER 1001
EXPOSE 4600
CMD ["node", "server/index.js"]
