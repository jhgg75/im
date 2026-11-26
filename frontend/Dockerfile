FROM node:20-alpine AS chat-build
WORKDIR /app

COPY frontend/chat/package*.json ./
RUN npm ci

COPY frontend/chat ./
RUN npm run build:h5

FROM node:24-alpine AS admin-build
WORKDIR /app

COPY frontend/admin/package*.json ./
RUN npm ci

COPY frontend/admin ./
RUN npm run build

FROM nginx:1.27-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=chat-build /app/dist/build/h5 /usr/share/nginx/html
COPY --from=admin-build /app/dist /usr/share/nginx/html/admin

EXPOSE 443
