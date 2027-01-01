FROM golang:1.27-alpine AS build
WORKDIR /src
COPY server/ ./server/
COPY identity/ ./identity/
RUN cd identity && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/note-atlas-identity .

FROM alpine:3.22
WORKDIR /app
COPY --from=build /out/note-atlas-identity /app/note-atlas-identity
EXPOSE 8083
ENTRYPOINT ["/app/note-atlas-identity"]
