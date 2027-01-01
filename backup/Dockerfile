# The version has to be that of the database, or newer.
FROM postgres:18
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
COPY backup.sh /usr/local/bin/backup
# PostgreSQL doesn't start as root.
USER postgres
ENTRYPOINT ["backup"]
CMD ["save"]
