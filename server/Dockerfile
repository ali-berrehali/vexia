FROM golang:1.22-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
COPY data ./data
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /vexia-server .

FROM alpine:3.20
RUN addgroup -S vexia && adduser -S vexia -G vexia && mkdir -p /data && chown vexia:vexia /data
COPY --from=build /vexia-server /usr/local/bin/vexia-server
USER vexia
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/api/health >/dev/null || exit 1
ENTRYPOINT ["vexia-server"]
