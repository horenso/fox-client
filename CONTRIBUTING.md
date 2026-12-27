Feel free to open issues. Not sure about PRs. As I said in README.md, I have no interest in reading any of this code. If you want to contribute, your best bet is probably to open an issue with the prompt.

## Production deployment

The app and proxy are deployed together in Docker on Dumbo2 at
https://fox.horenso.dev. Follow [DEPLOYMENT.md](DEPLOYMENT.md) to build and update
the service. The Verify workflow runs tests, type checks, and Docker smoke tests;
it does not publish or deploy the app.
