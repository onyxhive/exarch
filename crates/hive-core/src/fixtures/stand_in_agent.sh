#!/bin/sh
printf '%s\n' "$4" >> launches
printf '%s\n' "$$" >> pids
trap 'sleep 0.6; exit 0' TERM
exec 3<&0
cat <&3 >> received &
wait
