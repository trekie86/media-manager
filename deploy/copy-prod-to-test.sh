#!/usr/bin/env bash
# Replace the test environment's movies, storage and genres with production's.
# Collection validators and indexes come along, so schema changes can be rehearsed.
# User accounts are not copied. Production is only read.
#
# Runs on the Docker host; credentials are read inside each Mongo container.
set -euo pipefail

SOURCE_PROJECT=${SOURCE_PROJECT:-media-manager}
TARGET_PROJECT=${TARGET_PROJECT:-media-manager-test}

if [ "$TARGET_PROJECT" = "media-manager" ] || [ "$TARGET_PROJECT" = "$SOURCE_PROJECT" ]; then
  echo "Refusing to overwrite project '$TARGET_PROJECT'" >&2
  exit 1
fi

container() { # project service
  local id
  id=$(docker ps -q \
    --filter "label=com.docker.compose.project=$1" \
    --filter "label=com.docker.compose.service=$2")
  if [ -z "$id" ] || [ "$(echo "$id" | wc -l)" -ne 1 ]; then
    echo "Expected one running '$2' container in project '$1'" >&2
    return 1
  fi
  echo "$id"
}

source_db=$(container "$SOURCE_PROJECT" mongodb)
target_db=$(container "$TARGET_PROJECT" mongodb)
backend=$(container "$TARGET_PROJECT" backend)

# Dump to a file first, so a failed dump never touches the test database
dump=$(mktemp)
trap 'rm -f "$dump"' EXIT

echo "Dumping $SOURCE_PROJECT (without users)"
docker exec "$source_db" sh -c 'exec mongodump --quiet \
  -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \
  --authenticationDatabase admin --db "$MONGO_INITDB_DATABASE" \
  --excludeCollection users --archive --gzip' > "$dump"

echo "Restoring into $TARGET_PROJECT"
docker exec -i "$target_db" sh -c 'exec mongorestore --quiet --drop \
  -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \
  --authenticationDatabase admin --nsInclude "$MONGO_INITDB_DATABASE.*" \
  --archive --gzip' < "$dump"

# The backend creates its indexes (and runs any migrations) at startup
echo "Restarting the test backend"
docker restart "$backend" > /dev/null
for _ in $(seq 1 45); do
  if [ "$(docker inspect -f '{{.State.Health.Status}}' "$backend")" = "healthy" ]; then
    echo "Done"
    exit 0
  fi
  sleep 2
done
echo "The test backend did not become healthy after the copy" >&2
docker logs --tail 80 "$backend" >&2
exit 1
