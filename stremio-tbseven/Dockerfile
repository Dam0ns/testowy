FROM node:18-alpine

WORKDIR /usr/src/app

# install dependencies
COPY package.json package-lock.json* ./
RUN npm install --production --no-audit --no-fund || npm install --production

# copy source
COPY . .

EXPOSE 7000

ENV PORT=7000

CMD ["node", "index.js"]
