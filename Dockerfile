FROM node:24-slim
WORKDIR /app
COPY . .
RUN node build.js
ENV DB_PATH=/data/stillnotes.db
EXPOSE 8787
CMD ["node", "server/server.js"]
