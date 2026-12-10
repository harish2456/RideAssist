# RIDEASSIST — PHASE 7 REAL PARTNER NOTIFICATION REPORT

**Status:** `NOT TESTED` (Zero Driver Partner Apps Installed on `Xiaomi 24069PC21I`)

---

## 1. Platform-by-Platform Status (`adb -s 9c5c03ce shell pm list packages`)

| Driver App | Package Name | Installed on `9c5c03ce` | Version | Genuine Notification Received | Parsing / Scoring / Alert / Dedupe |
| --- | --- | --- | --- | --- | --- |
| Uber Driver | `com.ubercab.driver` | **No** | N/A | No | **NOT TESTED** |
| Rapido Captain | `com.rapido.rider` / `.captain` | **No** (`com.rapido.passenger` customer app only) | N/A | No | **NOT TESTED** |
| Ola Driver | `com.olacabs.oladriver` | **No** | N/A | No | **NOT TESTED** |
| Namma Yatri Driver | `in.juspay.nammayatripartner` | **No** | N/A | No | **NOT TESTED** |
| inDrive Driver | `sinet.startup.inDriver` | **No** | N/A | No | **NOT TESTED** |
| Porter Partner | `com.porter.driver` | **No** | N/A | No | **NOT TESTED** |

*Note:* Passenger applications are strictly distinguished from driver applications. Synthetic fixture tests pass separately and are never counted as real partner compatibility.
