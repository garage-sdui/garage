# @garage/sample

## 0.3.0

### Minor Changes

- A module file names the repository its screens are in (`repo`, and `screensDir` if it is not `screens`), so Studio knows where to open a pull request. `garage rollout <screen> --env <env> --percent N` sends what is rolling out to more people (100 is everyone), and `--stop` stops it.

## 0.2.0

### Minor Changes

- The made-up example module the platform's own tests use is published, so the repos that test against it can install it.
