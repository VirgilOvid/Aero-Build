# The version has to be that of the database, or newer.
FROM postgres:18-alpine
RUN apk add --no-cache curl
COPY backup.sh /usr/local/bin/backup
# PostgreSQL doesn't start as root.
USER postgres
ENTRYPOINT ["backup"]
CMD ["save"]
