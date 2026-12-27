Feel free to open issues. Not sure about PRs. As I said in README.md, I have no interest in reading any of this code. If you want to contribute, your best bet is probably to open an issue with the prompt.

## Production deployment

The app and proxy are deployed together in Docker on Dumbo2 at
https://fox.horenso.dev. Follow [DEPLOYMENT.md](DEPLOYMENT.md) to build and update
the service. The Verify and deploy workflow runs tests, type checks, and Docker
smoke tests. After both verification jobs pass, pushes to `main` publish the tested
image to GHCR and deploy it to Dumbo2. Pull requests and other branches never deploy.
