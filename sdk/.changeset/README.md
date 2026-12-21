# Changesets

Every change to a package that other repos use comes with a changeset: `pnpm changeset`.
It says which packages change and by how much (patch, minor, major). `pnpm version` turns the
changesets into new versions and changelogs; `pnpm release` builds and publishes them to the registry.
