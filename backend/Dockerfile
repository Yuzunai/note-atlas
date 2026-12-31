FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY main.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/fieldmap .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates
WORKDIR /app
COPY --from=build /out/fieldmap /app/fieldmap
ENV PORT=8080
ENV DATABASE_PATH=/app/data/fieldmap.sqlite
EXPOSE 8080
ENTRYPOINT ["/app/fieldmap"]
