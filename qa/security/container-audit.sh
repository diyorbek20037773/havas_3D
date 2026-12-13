#!/bin/sh
# Container hardening audit of the running local stack.
for c in havas-api-1 havas-web-1; do
  echo "=== $c"
  docker inspect $c --format 'User={{.Config.User}} Privileged={{.HostConfig.Privileged}} ReadonlyRootfs={{.HostConfig.ReadonlyRootfs}} CapAdd={{.HostConfig.CapAdd}} CapDrop={{.HostConfig.CapDrop}} SecurityOpt={{.HostConfig.SecurityOpt}} PidMode={{.HostConfig.PidMode}} NetMode={{.HostConfig.NetworkMode}} Memory={{.HostConfig.Memory}} PidsLimit={{.HostConfig.PidsLimit}} CPUs={{.HostConfig.NanoCpus}}'
  echo 'Mounts:'; docker inspect $c --format '{{range .Mounts}}  {{.Type}} {{.Source}} -> {{.Destination}} rw={{.RW}}{{"\n"}}{{end}}'
  echo 'Ports:'; docker inspect $c --format '{{json .NetworkSettings.Ports}}'
  docker exec $c sh -c 'id; echo "-- procs:"; ps -o user,pid,args 2>/dev/null | head; echo "-- CapEff:"; grep -E "CapEff|CapBnd|NoNewPrivs|Seccomp:" /proc/1/status; echo "-- docker.sock?"; ls -la /var/run/docker.sock 2>&1 | head -1; echo "-- write test /:"; touch /x 2>&1 | head -1; echo "-- write /tmp:"; touch /tmp/x && echo ok'
done
echo '=== docker.sock mounted anywhere?'
docker inspect havas-api-1 havas-web-1 --format '{{range .Mounts}}{{.Source}} {{end}}' | grep -c docker.sock
echo '=== api reachable from host (should be no)'; curl -s -m 3 -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/health || echo 'not published'
echo '=== certs volume key perms'; docker exec havas-web-1 ls -la /etc/letsencrypt/live/havas/
echo '=== ports published'; docker ps --format '{{.Names}} {{.Ports}}'
