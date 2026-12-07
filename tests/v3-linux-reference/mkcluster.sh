#!/bin/bash
# mkcluster.sh <name> <port> : cluster PG16 tạm, trust auth, chỉ dùng thử
B=/usr/lib/postgresql/16/bin; D=/tmp/pg_$1
su postgres -c "$B/pg_ctl -D $D stop -m immediate" >/dev/null 2>&1; rm -rf $D
su postgres -c "$B/initdb -D $D -A trust -U postgres" >/dev/null && su postgres -c "$B/pg_ctl -D $D -o '-p $2 -k /tmp' -l /tmp/pg_$1.log -w start" >/dev/null && echo "cluster $1 port $2 ok"
