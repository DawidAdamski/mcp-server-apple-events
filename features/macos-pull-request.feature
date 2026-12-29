Feature: Verify the native helper on pull requests
  Scenario: Build the exact revision under review
    Given a pull request against any branch
    When the macOS job checks out the head
    Then it rebuilds the helper for Apple silicon without signing credentials
    And it checks the signature and exact CLI options without requesting access

  Scenario: Test the package a user would install
    Given the freshly built CLI and TypeScript server
    When the job installs a local npm tarball with lifecycle scripts disabled
    Then the packaged binary matches the verified one and reports the source version
    And the downloaded archive identifies the source commit and has checksums
    And no code or package is pushed or published

  Scenario: Verify the location alarm interface without writing a reminder
    Given a helper built for the location alarm feature
    When the check reads reminder creation and update help
    Then both commands expose location, latitude, longitude, radius and proximity
    And only update requires the clear-location flag
