# Changelog

## [2.5.0]
### Added
- `read priority array` node: reads the priority array and relinquish default of AO, AV, BO, BV, MSO and MSV points, output as `{ "deviceName.pointName": { "<priority>": value, "rdef": value } }`. A device is no longer read after its first timeout.

### Fixed
- With concurrent device reads, a device making more than 255 requests could reuse the invoke ID of another device's outstanding request, giving it the wrong value. Invoke IDs are now released when each request completes.
- A concurrency setting below 1 no longer stalls the job queue; it is treated as 1.
- Reading an array one index at a time now stops at an empty reply, and is limited to 100000 items.

## [2.4.0]
### Added
- `discover_point` has a `Read Description` option (off by default) that adds `description` to each point; it is `""` when the object has none. This adds one read request per object.

## [2.3.2]
### Fixed
- Requests no longer send the device's `maxApdu` as "Max APDU Length Accepted", which produced invalid headers and `Error device/other` on strict devices.
- `smartReadProperty` batch size clamped to 1476; failed batches skip batching for 30 minutes per device instead of retrying.

## [2.3.1]
### Fixed
- `discover_device` reinstated `msg.network`, `msg.lowLimit` and `msg.highLimit` override to discover specific device ranges.

## [2.3.0]
### Added
- Update production version to match 2.3.0-alpha.1 release

## [2.3.0-alpha.1]
### Added
- `read_schedule` decodeDateHex added weekday decode

## [2.3.0-alpha.0]
### Added
- Added Discover and read `Schedule`

## [2.2.2]
### Added
- Update production version to match 2.2.2-alpha.3 release

## [2.2.2-alpha.3]
### Added
- Option to disable `emit error` in `read point` and `write point`

## [2.2.2-alpha.2]
### Fixed
- Fixed CICD script

## [2.2.2-alpha.1]
### Fixed
- Fixed CICD script

## [2.2.2-alpha.0]
### Added
- `CoalescedJobQueue` added `onStart` and `onStop` hooks
- auto sync to `red-bacnet-public` repo

### Fixed
- `discover device` fixed `#IAmHandler` memory leak issue
- `CICD` Fixed broken pipeline due to package registry caching / propagation issue

## [2.2.1]
### Fixed
- Fixed unhandled promise rejections in BACnet `jobs` that could hang the job queue or crash Node-RED; errors are now reported instead.

## [2.2.0]
### Changed
- Matched v2.2.0-alpha.2 release

## [2.2.0-alpha.2]
### Changed
- all `nodes` retained original `msg` properties
- `writePoint` emit `payload` with failed points after completion

## [2.2.0-alpha.1]
### Changed
- `ConcorrentTasksWithNetworkAwareness` added `invoke-id` generator and tracking
- `writePoint` output `msg.payload` about failed write points after completion, and `msg.result` about written points statistics
- `discoverPoint` send output on every device discovery completed ([] if failed), removed `groupExportDeviceCount` feature and add `msg.device` to output
- refactored all nodes to retain original `msg` properties

## [2.2.0-alpha.0]
### Changed
- `ConcurrentTask` changed to `ConcorrentTasksWithNetworkAwareness` round robin distributing task according to IP address to reduce congestion on a particular network

## [2.1.1]
### Changed
- Reinstated `globalBroadcastAddress` filter in transport

## [2.1.0]
### Changed
- Matched v2.1.0-alpha.0 release
- Removed `globalBroadcastAddress` filter from transport

## [2.1.0-alpha.0]
### Added
- BACnet client now listening to both `interface` and `broadcastAddress`

### Changed
- `discover_devices` to drop devices that are not within the low and high limit

### Fixed
- Fixed unable to discover devices from broadcast when `interface` is not set to `0.0.0.0`


## [2.0.3]
### Fixed
- Added unique job id to same node type to avoid same time triggered nodes job being coalesced

## [2.0.2]
### Fixed
- CI pipeline adjustments

## [2.0.1]
### Fixed
- CI pipeline adjustments

## [2.0.0]
### Changed
- Replaced independent node `CoalescedJobQueue` with global queue with priority

## [2.0.0-alpha.0]
### Changed
- Initial testing: replaced independent node `CoalescedJobQueue` with global queue with priority

## [1.4.7]
### Added
- Added CICD workflow

## [1.4.1]
### Changed
- `discover_point` allows device id to be null, to discover based on IP configuration

## [1.4.0]
### Changed
- `read_point` readMethod removed `Read Multiple Fallback Single` option

### Fixed
- Fixed dummy event emitter not catching output and error
- Fixed read point event emitter not catching error

## [1.3.0]
### Added
- WritePoint added concurrentTaskDelay config to control delay between concurrent tasks

### Changed
- Default maxConcurrentDeviceRead to 1 for discover_point, read_point and write_point

## [1.2.0]
### Added
- DiscoverPoint and ReadPoint added concurrentTaskDelay config to control delay between concurrent tasks

## [1.1.5]
### Change
- ReadPoint to not add device to task queue if no points attached to device

## [1.1.4]
### Added
- DiscoverPoint added new discover mode: Analog and Binary only

## [1.1.3]
### Change
- ReadPoint and WritePoint input schema to strip unknown properties instead of rejecting them

## [1.1.2]
### Change
- WritePoint to not fail if point not found in points config, only raise error

## [1.1.1]
### Added
- Unit test for BACnet string points

### Fixed
- Reading offline device points run infinitely
- Unit test failure

## [1.1.0]
### Changed
- Implemented auto resize batch size when querying using readPropertyMultiple to improve performance
- Added readPropertyMultiple to read object list to reduce query speed
- Changed strategy when discovering device name, implemented delay instead of burst to reduce traffic congestion and yield better result
- Force use readProperty to read multistate object to improve result

### Fixed
- Failure to discover device name for Forwarded NPDU devices
- Missed bacnet objects when using discover point

## [1.0.22]
### Fixed
- Removed console.log in Read Point

## [1.0.22]
### Fixed
- Read Point supports string reading

## [1.0.21]
### Fixed
- Fixed discovering points failed when using BACnet router IP to ms/tp

## [1.0.20]
### Fixed
- Fixed failure to parse bacnet result with multiple property ids
