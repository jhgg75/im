FROM node:20-alpine AS chat-build
WORKDIR /app

COPY frontend/chat/package*.json ./
RUN npm ci

COPY frontend/chat ./
RUN npm run build:h5

FROM node:24-alpine AS admin-build
WORKDIR /app

COPY frontend/admin/package*.json ./
COPY frontend/admin ./
RUN corepack enable && corepack prepare pnpm@10.33.4 --activate && pnpm install --frozen-lockfile
RUN pnpm --filter @vben/web-antd typecheck && pnpm build

FROM nginx:1.27-alpine
ARG IM_HTTP_TRIAL=false
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY frontend/nginx.http.conf /tmp/nginx.http.conf
COPY --from=chat-build /app/dist/build/h5 /usr/share/nginx/html
COPY --from=admin-build /app/dist /usr/share/nginx/html/admin
RUN if [ "$IM_HTTP_TRIAL" = "true" ]; then \
      cp /tmp/nginx.http.conf /etc/nginx/conf.d/default.conf; \
      printf 'window.__IMAPP_CONFIG__={allowInsecureHttp:true};\n' > /usr/share/nginx/html/static/runtime-config.js; \
    fi

EXPOSE 443
