# The relay as an image: the static binary and nothing else. Built by .github/workflows/bar-relay.yml
# from the release binary (bar-relay in the build context).
FROM scratch
COPY bar-relay /bar-relay
USER 65534:65534
ENTRYPOINT ["/bar-relay"]
CMD ["--config", "/etc/bar-relay/bar-relay.toml"]
