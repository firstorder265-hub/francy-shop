FROM node:24-alpine

WORKDIR /app

COPY package.json server.js ./
COPY src ./src
COPY uploads ./uploads

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server.js"]
