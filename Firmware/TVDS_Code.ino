#include <Wire.h>
#include <HardwareSerial.h>
#include <math.h>
#include <time.h>
#include <WiFi.h>
#include <Firebase_ESP_Client.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/task.h>

// Wi-Fi and Firebase settings
#define WIFI_SSID "*******"  //Wifi credentials reducted deliberately
#define WIFI_PASSWORD "*****"
#define FIREBASE_API_KEY "*****"  //Wifi credentials reducted deliberately  //Wifi credentials reducted deliberately
#define FIREBASE_DATABASE_URL "https://transformer-protection-46790-default-rtdb.firebaseio.com"
#define FIREBASE_USER_EMAIL "*****"  //Login credentials reducted deliberately  //Login credentials reducted deliberately
#define FIREBASE_USER_PASSWORD "*****"  //Login credentials reducted deliberately  //Login credentials reducted deliberately
#define TRANSFORMER_ID "TX-001"

// Pin assignments
const uint8_t PIN_PIR = 4;
const uint8_t PIN_BUZZER = 42;
const uint8_t PIN_LED_GREEN = 41;
const uint8_t PIN_LED_RED = 2;
const uint8_t PIN_SIGNAL_IN = 9;
const uint8_t I2C_SDA_PIN = 47;
const uint8_t I2C_SCL_PIN = 48;
const uint8_t GSM_RX_PIN = 16;
const uint8_t GSM_TX_PIN = 17;
const char SMS_NUMBER[] = "+265882848380";        //GSM receipt number
const char SMS_MESSAGE[] = "Vandalism event at Transformer TX-001 MUBAS Blantyre CBD Substation, Coordinates (-15.7861, 35.0058)";   //GSM message
HardwareSerial sim800l(1);  

// SMS sending states
enum SmsState { SMS_IDLE, SMS_TEXT_MODE, SMS_PROMPT, SMS_RESULT };
SmsState smsState = SMS_IDLE;
String gsmResponse;
unsigned long smsStepStarted = 0;
uint8_t pendingSmsCount = 0;
bool alarmWasActive = false;
void queueAlarmSMS()    //limit SMS queues
{
  if (pendingSmsCount < 5)
  {
    pendingSmsCount++;
  }
}
void serviceGSM()
{
  // Send SMS messages
  while (sim800l.available())
  {
    char c = (char)sim800l.read();
    if (smsState != SMS_IDLE)
    {
      gsmResponse += c;
      if (gsmResponse.length() > 512)
        gsmResponse.remove(0, gsmResponse.length() - 512);
    }
  }
  if (smsState == SMS_IDLE)
  {
    if (pendingSmsCount == 0) return;
    pendingSmsCount--;
    gsmResponse = "";
    sim800l.println("AT+CMGF=1");             
    smsState = SMS_TEXT_MODE;
    smsStepStarted = millis();
    return;
  }
  if (gsmResponse.indexOf("ERROR") >= 0)
  {
    smsState = SMS_IDLE;
    return;
  }
  if (smsState == SMS_TEXT_MODE && gsmResponse.indexOf("\r\nOK\r\n") >= 0)
  {
    gsmResponse = "";
    sim800l.print("AT+CMGS=\"");
    sim800l.print(SMS_NUMBER);
    sim800l.println("\"");
    smsState = SMS_PROMPT;
    smsStepStarted = millis();
  }
  else if (smsState == SMS_PROMPT && gsmResponse.indexOf('>') >= 0)
  {
    gsmResponse = "";
    sim800l.print(SMS_MESSAGE);            //GSM code to send message when SMS state is idle
    sim800l.write(26); 
    smsState = SMS_RESULT;
    smsStepStarted = millis();
  }
  else if (smsState == SMS_RESULT &&
           gsmResponse.indexOf("+CMGS:") >= 0 &&
           gsmResponse.indexOf("\r\nOK\r\n") >= 0)
  {
    smsState = SMS_IDLE;
  }
  unsigned long timeoutMs = (smsState == SMS_RESULT) ? 60000UL : 10000UL;
  if (smsState != SMS_IDLE && millis() - smsStepStarted >= timeoutMs)
  {
    if (smsState == SMS_PROMPT) sim800l.write(27); // Cancel text entry after GSM timeout
    smsState = SMS_IDLE;
  }
}

const uint8_t MPU_ADDR = 0x68;
const uint8_t REG_PWR_MGMT_1 = 0x6B;
const uint8_t REG_ACCEL_XOUT_H = 0x3B;
const unsigned long SAMPLE_INTERVAL_MS = 100;   //sampling intervals from sensors 
const unsigned long CALIBRATION_TIME_MS = 10000;   //Calibration time for MPU6050 (10seconds)
const float ALARM_THRESHOLD = 0.30f;       //alarm triggering threshold
const uint8_t ALARM_CONFIRM_SAMPLES = 3;   //trigger alarm after 3 samples above 0.3 threshold for confirmation
const uint8_t ALARM_CLEAR_SAMPLES = 20;    //reset to normal after 20 samples below threshold
const float PIR_WEIGHT = 0.14843118f;      //PIR sensor weight
const float VIBRATION_WEIGHT = 0.19454843f;//Vibration weight
const float TILT_WEIGHT = 0.23123598f;     //Tilt weight
const float SIGNAL_LOST_WEIGHT = 0.42578441f;//earth loop weight
const float TILT_DEADBAND_DEG = 2.0f;        //2 degree change considered significant enough for tilt value change (reduce noise)
const float TILT_THRESHOLD_DEG = 20.0f;      //tilt of 20 degrees should be equal to tilt value of 1
const float VIBRATION_DEADBAND_G = 0.02f;    //0.02g change considered significant enough for vibration value change (reduce noise)
const float VIBRATION_THRESHOLD_G = 0.15f;   //0.1g should equal vibration value of 1

// Variables to store MPU calibration data
float prevAccelMag = 1.0f;
float baselineX = 0.0f;
float baselineY = 0.0f;
float baselineZ = 0.0f;
bool alarmState = false;
uint8_t alarmConfirmCount = 0;       //Variable to store sampling count (3 true samples should cause alarm to trip)
uint8_t alarmClearCount = 0;         //Variable to store sampling count (20 false samples should cause alarm to reset-this eliminates constant trip and reset)
//Firebase settings and functions
FirebaseData firebaseData;
FirebaseData alarmData;
FirebaseData commandStream;
FirebaseData maintenanceData;
FirebaseAuth firebaseAuth;
FirebaseConfig firebaseConfig;
unsigned long lastFirebaseUpload = 0;
const unsigned long FIREBASE_UPLOAD_INTERVAL_MS = 500;      //upload rate to dashborad
String activeAlarmKey = "";
volatile bool maintenanceMode = false;                     
bool maintenanceStreamStarted = false;
volatile bool maintenanceExpiryPending = false;
volatile bool maintenanceTimedOut = false;
unsigned long lastMaintenanceStreamAttempt = 0;
volatile uint64_t maintenanceExpiresAt = 0;
struct DashboardData
{
  bool motion;
  bool earthWireIntact;
  bool alarm;
  float vibrationG;
  float tiltDegrees;
  float weightedSum;
};
struct FirebaseAlarmEvent
{
  bool newAlarm;
  bool alarmCleared;
  bool earthWireIntact;
  bool motion;
  float vibrationG;
  float tiltDegrees;
  float weightedSum;
};
DashboardData pendingDashboardData;
bool dashboardDataPending = false;
QueueHandle_t firebaseAlarmQueue = nullptr;
portMUX_TYPE dashboardDataMux =
  portMUX_INITIALIZER_UNLOCKED;
portMUX_TYPE maintenanceStateMux =
  portMUX_INITIALIZER_UNLOCKED;

// Start the MPU6050 and read its acceleration values.
bool setupMPU6050()
{
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(REG_PWR_MGMT_1);
  Wire.write(0x00);
  uint8_t status = Wire.endTransmission();
  delay(50);
  return status == 0;
}
bool readAccelRaw(
  int16_t &ax,
  int16_t &ay,
  int16_t &az
)
{
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(REG_ACCEL_XOUT_H);
  if (Wire.endTransmission(false) != 0)
  {
    return false;
  }
  const uint8_t bytesRequested = 6;
  if (
    Wire.requestFrom(
      (int)MPU_ADDR,
      (int)bytesRequested
    ) != bytesRequested
  )
  {
    return false;
  }
  ax = (Wire.read() << 8) | Wire.read();
  ay = (Wire.read() << 8) | Wire.read();
  az = (Wire.read() << 8) | Wire.read();
  return true;
}
float rawToG(int16_t raw)      //To convert acceleration to g unit
{
  return (float)raw / 16384.0f;
}

// Calculate acceleration size and vibration score.
float calculateAccelMagnitude(
  float ax,
  float ay,
  float az
)
{
  return sqrtf(      //to compute tilt angle (multiple axis tilt)
    ax * ax +
    ay * ay +
    az * az
  );
}
float computeVibration(
  float accelMag,
  float previousMag,
  float &vibrationG
)
{
  vibrationG =                       //to compute change in vibration from calibrated baseline value (previousMag)
    fabs(accelMag - previousMag);
  float vibrationScore = 0.0f;
  if (vibrationG > VIBRATION_DEADBAND_G)
  {
    vibrationScore =             //to normalize the value of vibration to a range of 0-1
      (vibrationG - VIBRATION_DEADBAND_G) /
      (VIBRATION_THRESHOLD_G - VIBRATION_DEADBAND_G);
  }
  if (vibrationScore > 1.0f)
  {
    vibrationScore = 1.0f;
  }
  return vibrationScore;
}

// Calculate the angle on each sensor axis.
void computeTiltAngles(
  float ax,
  float ay,
  float az,
  float &xAngle,
  float &yAngle,
  float &zAngle
)
{
  float magnitude =
    sqrtf(
      ax * ax +
      ay * ay +
      az * az
    );
  if (magnitude < 1e-6f)
  {
    xAngle = 0.0f;
    yAngle = 0.0f;
    zAngle = 0.0f;
    return;
  }
  float nx = ax / magnitude;
  float ny = ay / magnitude;
  float nz = az / magnitude;
  nx = constrain(nx, -1.0f, 1.0f);
  ny = constrain(ny, -1.0f, 1.0f);
  nz = constrain(nz, -1.0f, 1.0f);
  xAngle =
    acosf(nx) * 180.0f / PI;
  yAngle =
    acosf(ny) * 180.0f / PI;
  zAngle =
    acosf(nz) * 180.0f / PI;
}

// Convert tilt movement into a score from 0 to 1.
float computeTiltScore(
  float xChange,
  float yChange,
  float zChange
)
{
  float maximumChange =
    max(
      xChange,
      max(
        yChange,
        zChange
      )
    );
  float tiltScore = 0.0f;
  if (maximumChange > TILT_DEADBAND_DEG)
  {
    tiltScore =
      (maximumChange - TILT_DEADBAND_DEG) /
      (TILT_THRESHOLD_DEG - TILT_DEADBAND_DEG);
  }
  if (tiltScore > 1.0f)
  {
    tiltScore = 1.0f;
  }
  return tiltScore;
}

// Set calibration values as starting tilt value (normal tilt value)
void calibrateTilt()
{
  unsigned long startTime = millis();
  unsigned long sampleCount = 0;
  float sumX = 0.0f;
  float sumY = 0.0f;
  float sumZ = 0.0f;
  int16_t ax_r = 0;
  int16_t ay_r = 0;
  int16_t az_r = 0;
  while (
    millis() - startTime <
    CALIBRATION_TIME_MS
  )
  {
    if (
      readAccelRaw(
        ax_r,
        ay_r,
        az_r
      )
    )
    {
      float axg =
        rawToG(ax_r);
      float ayg =
        rawToG(ay_r);
      float azg =
        rawToG(az_r);
      float xAngle;
      float yAngle;
      float zAngle;
      computeTiltAngles(
        axg,
        ayg,
        azg,
        xAngle,
        yAngle,
        zAngle
      );
      sumX += xAngle;
      sumY += yAngle;
      sumZ += zAngle;
      sampleCount++;
    }
  }
  if (sampleCount > 0)
  {
    baselineX =
      sumX / sampleCount;
    baselineY =
      sumY / sampleCount;
    baselineZ =
      sumZ / sampleCount;
  }
  else
  {
    baselineX = 0.0f;
    baselineY = 0.0f;
    baselineZ = 0.0f;
  }
  if (
    readAccelRaw(
      ax_r,
      ay_r,
      az_r
    )
  )
  {
    float axg =
      rawToG(ax_r);
    float ayg =
      rawToG(ay_r);
    float azg =
      rawToG(az_r);
    prevAccelMag =
      calculateAccelMagnitude(
        axg,
        ayg,
        azg
      );
  }
}

// Setup Wifi connection and Firebase settings.
void setupFirebase()
{
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(        //login to wifi
    WIFI_SSID,
    WIFI_PASSWORD);
  unsigned long connectionStarted =
    millis();
  while (
    WiFi.status() != WL_CONNECTED &&
    millis() - connectionStarted < 15000UL)
  {
    serviceGSM();
    delay(250);
  }
  firebaseConfig.api_key =
    FIREBASE_API_KEY;
  firebaseConfig.database_url =
    FIREBASE_DATABASE_URL;
  firebaseAuth.user.email =
    FIREBASE_USER_EMAIL;
  firebaseAuth.user.password =
    FIREBASE_USER_PASSWORD;
}

// To enter and exit maintenance mode
bool getMaintenanceMode()
{
  portENTER_CRITICAL(
    &maintenanceStateMux);
  bool active =
    maintenanceMode;
  portEXIT_CRITICAL(
    &maintenanceStateMux);
  return active;
}

// Turn maintenance mode off automatically after timeout
void checkMaintenanceTimeout()
{
  time_t currentTime = time(nullptr);
  portENTER_CRITICAL(
    &maintenanceStateMux);
  if (
    maintenanceMode &&
    maintenanceExpiresAt > 0 &&
    currentTime > 1600000000 &&
    (uint64_t)currentTime * 1000ULL >=
    maintenanceExpiresAt)
  {
    maintenanceMode = false;
    maintenanceExpiresAt = 0;
    maintenanceExpiryPending = true;
    maintenanceTimedOut = true;
  }
  portEXIT_CRITICAL(
    &maintenanceStateMux);
}

// Keep the Firebase maintenance command stream active.
void updateMaintenanceMode()
{
  if (!Firebase.ready())
  {
    return;
  }
  portENTER_CRITICAL(
    &maintenanceStateMux);
  bool expiryPending =
    maintenanceExpiryPending;
  portEXIT_CRITICAL(
    &maintenanceStateMux);
  if (expiryPending)
  {
    String activePath =
      String("commands/") +
      TRANSFORMER_ID +
      "/active";
    if (
      Firebase.RTDB.setBoolAsync(
        &maintenanceData,
        activePath.c_str(),
        false)
    )
    {
      portENTER_CRITICAL(
        &maintenanceStateMux);
      maintenanceExpiryPending = false;
      portEXIT_CRITICAL(
        &maintenanceStateMux);
    }
  }
  if (!maintenanceStreamStarted)
  {
    if (
      millis() - lastMaintenanceStreamAttempt <
      3000UL)
    {
      return;
    }
    lastMaintenanceStreamAttempt = millis();
    String commandPath =
      String("commands/") +
      TRANSFORMER_ID +
      "/active";
    maintenanceStreamStarted =
      Firebase.RTDB.beginStream(
        &commandStream,
        commandPath.c_str());
    return;
  }
  if (!Firebase.RTDB.readStream(&commandStream))
  {
    if (!commandStream.streamTimeout())
    {
      maintenanceStreamStarted = false;
    }
    return;
  }
  if (
    commandStream.streamAvailable() &&
    commandStream.dataTypeEnum() ==
    firebase_rtdb_data_type_boolean)
  {
    bool newMaintenanceMode =
      commandStream.boolData();
    portENTER_CRITICAL(
      &maintenanceStateMux);
    bool timedOut =
      maintenanceTimedOut;
    portEXIT_CRITICAL(
      &maintenanceStateMux);
    if (timedOut && newMaintenanceMode)
    {
      return;
    }
    uint64_t newExpiry = 0;
    if (newMaintenanceMode)
    {
      String expiryPath =
        String("commands/") +
        TRANSFORMER_ID +
        "/expiresAt";
      if (
        Firebase.RTDB.getDouble(
          &maintenanceData,
          expiryPath.c_str())
      )
      {
        newExpiry =
          (uint64_t)maintenanceData.doubleData();
      }
    }
    portENTER_CRITICAL(
      &maintenanceStateMux);
    bool maintenanceChanged =
      newMaintenanceMode != maintenanceMode;
    maintenanceMode =
      newMaintenanceMode;
    if (newMaintenanceMode)
    {
      maintenanceExpiresAt =
        newExpiry;
    }
    else
    {
      maintenanceExpiresAt = 0;
      maintenanceExpiryPending = false;
      maintenanceTimedOut = false;
    }
    portEXIT_CRITICAL(
      &maintenanceStateMux);
  }
}

// To trigger alarm state after 3 confirmed samples
bool updateAlarmState(float weightedSum)
{
  if (!alarmState)
  {
    alarmClearCount = 0;
    if (weightedSum >= ALARM_THRESHOLD)
    {
      if (alarmConfirmCount < ALARM_CONFIRM_SAMPLES)
      {
        alarmConfirmCount++;
      }
      if (alarmConfirmCount >= ALARM_CONFIRM_SAMPLES)
      {
        alarmState = true;
        alarmConfirmCount = 0;
      }
    }
    else
    {
      alarmConfirmCount = 0;
    }
  }
  else
  {
    alarmConfirmCount = 0;
    if (weightedSum < ALARM_THRESHOLD)
    {
      if (alarmClearCount < ALARM_CLEAR_SAMPLES)         //to exit alarm state after 20 cnfirmed negative samples below 0.3
      {
        alarmClearCount++;
      }
      if (alarmClearCount >= ALARM_CLEAR_SAMPLES)
      {
        alarmState = false;
        alarmClearCount = 0;
      }
    }
    else
    {
      alarmClearCount = 0;
    }
  }
  return alarmState;
}

// Upload sensor state to the dashboard.
void uploadDashboardData(
  bool motion,
  bool earthWireIntact,
  bool alarm,
  float vibrationG,
  float tiltDegrees,
  float weightedSum)
{
  if (!Firebase.ready())
  {
    return;
  }
  FirebaseJson transformer;
  transformer.set("online", true);
  transformer.set(
    "maintenanceMode",
    getMaintenanceMode());
  transformer.set("demoData", false);
  transformer.set("sensors/pirMotion", motion);
  transformer.set("sensors/earthWireIntact", earthWireIntact);
  transformer.set("sensors/buzzerActive", alarm);
  transformer.set("sensors/vibrationG", vibrationG);
  transformer.set(
    "sensors/vibrationDetected",
    vibrationG >= VIBRATION_THRESHOLD_G);
  transformer.set("sensors/tiltDegrees", tiltDegrees);
  transformer.set("sensors/wifiRssiDbm", WiFi.RSSI());
  transformer.set("sensors/weightedFusionScore", weightedSum);
  transformer.set("lastSeen/.sv", "timestamp");
  String transformerPath =
    String("transformers/") +
    TRANSFORMER_ID;
  Firebase.RTDB.updateNodeSilent(
    &firebaseData,
    transformerPath.c_str(),
    &transformer);
}

// Record new alarms and alarm clear events in Firebase.
void updateFirebaseAlarm(
  bool newAlarm,
  bool alarmCleared,
  bool earthWireIntact,
  bool motion,
  float vibrationG,
  float tiltDegrees,
  float weightedSum)
{
  if (!Firebase.ready())
  {
    return;
  }
  if (newAlarm)
  {
    FirebaseJson event;
    event.set("transformerId", TRANSFORMER_ID);
    event.set(
      "type",
      !earthWireIntact ? "EARTH_WIRE_LOSS" :
      motion ? "MOTION_DETECTED" :
      vibrationG >= VIBRATION_THRESHOLD_G ? "VIBRATION_DETECTED" :
      "TILT_DETECTED");
    event.set("message", "Alarm triggered");
    event.set("severity", "HIGH");
    event.set("active", true);
    event.set("vibrationG", vibrationG);
    event.set("tiltDegrees", tiltDegrees);
    event.set("weightedFusionScore", weightedSum);
    event.set("createdAt/.sv", "timestamp");
    if (
      Firebase.RTDB.pushJSON(
        &alarmData,
        "alarms",
        &event)
    )
    {
      activeAlarmKey =
        alarmData.pushName();
    }
  }
  else if (
    alarmCleared &&
    activeAlarmKey.length() > 0)
  {
    FirebaseJson clearedEvent;
    clearedEvent.set("active", false);
    clearedEvent.set("clearedAt/.sv", "timestamp");
    Firebase.RTDB.updateNode(
      &alarmData,
      (String("alarms/") + activeAlarmKey).c_str(),
      &clearedEvent);
    activeAlarmKey = "";
  }
}

// Store the latest dashboard values for the Firebase tasks
void queueDashboardData(
  bool motion,
  bool earthWireIntact,
  bool alarm,
  float vibrationG,
  float tiltDegrees,
  float weightedSum)
{
  DashboardData latestData;
  latestData.motion = motion;
  latestData.earthWireIntact =
    earthWireIntact;
  latestData.alarm = alarm;
  latestData.vibrationG = vibrationG;
  latestData.tiltDegrees = tiltDegrees;
  latestData.weightedSum = weightedSum;
  portENTER_CRITICAL(
    &dashboardDataMux);
  pendingDashboardData = latestData;
  dashboardDataPending = true;
  portEXIT_CRITICAL(
    &dashboardDataMux);
}

// Store alarm events for the Firebase tasks
void queueFirebaseAlarm(
  bool newAlarm,
  bool alarmCleared,
  bool earthWireIntact,
  bool motion,
  float vibrationG,
  float tiltDegrees,
  float weightedSum)
{
}

// Run Firebase work in the background
void firebaseTask(void *parameter)
{
  Firebase.begin(
    &firebaseConfig,
    &firebaseAuth);
  Firebase.reconnectWiFi(true);
  for (;;)
  {
    if (Firebase.ready())
    {
      FirebaseAlarmEvent event;
      if (
        firebaseAlarmQueue != nullptr &&
        xQueueReceive(
          firebaseAlarmQueue,
          &event,
          0) == pdTRUE)
      {
        updateFirebaseAlarm(
          event.newAlarm,
          event.alarmCleared,
          event.earthWireIntact,
          event.motion,
          event.vibrationG,
          event.tiltDegrees,
          event.weightedSum);
      }
      DashboardData latestData;
      bool uploadPending = false;
      portENTER_CRITICAL(
        &dashboardDataMux);
      if (dashboardDataPending)
      {
        latestData =
          pendingDashboardData;
        dashboardDataPending = false;
        uploadPending = true;
      }
      portEXIT_CRITICAL(
        &dashboardDataMux);
      if (uploadPending)
      {
        uploadDashboardData(
          latestData.motion,
          latestData.earthWireIntact,
          latestData.alarm,
          latestData.vibrationG,
          latestData.tiltDegrees,
          latestData.weightedSum);
      }
      updateMaintenanceMode();
    }
    vTaskDelay(
      pdMS_TO_TICKS(10));
  }
}
void setup()
{
  // Set pin modes
  pinMode(
    PIN_PIR,
    INPUT
  );
  pinMode(
    PIN_BUZZER,
    OUTPUT
  );
  pinMode(
    PIN_LED_GREEN,
    OUTPUT);
  pinMode(
    PIN_LED_RED,
    OUTPUT);
  pinMode(
    PIN_SIGNAL_IN,
    INPUT_PULLDOWN);
  digitalWrite(
    PIN_BUZZER,
    LOW);
  digitalWrite(
    PIN_LED_GREEN,
    LOW);
  digitalWrite(
    PIN_LED_RED,
    LOW);
  sim800l.begin(9600, SERIAL_8N1, GSM_RX_PIN, GSM_TX_PIN);
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  setupMPU6050();
  calibrateTilt();
  setupFirebase();

  // Start the Firebase alarm queue and background tasks
  firebaseAlarmQueue =
    xQueueCreate(
      20,
      sizeof(FirebaseAlarmEvent));
  xTaskCreatePinnedToCore(
      firebaseTask,
      "FirebaseTask",
      12288,
      nullptr,
      1,
      nullptr,
       0);
  digitalWrite(
    PIN_LED_GREEN,
    HIGH);
}
void loop()
{
  // Service communications before reading the sensors
  serviceGSM();
  checkMaintenanceTimeout();
  static unsigned long lastSample = 0;
  unsigned long now =
    millis();
  if (
    now - lastSample <
    SAMPLE_INTERVAL_MS)
  {
    return;
  }
  lastSample =
    now;
  // Read the PIR and earth-loop sensors
  int pirRaw =
    digitalRead(
      PIN_PIR);
  float pirVal =
    (pirRaw == HIGH)
    ? 1.0f
    : 0.0f;
  int signalInput =
    digitalRead(
      PIN_SIGNAL_IN
    );
  float Earth =
    (signalInput == HIGH)
    ? 0.0f
    : 1.0f;
  // Read and process the MPU6050 values.
  int16_t ax_r = 0;
  int16_t ay_r = 0;
  int16_t az_r = 0;
  bool ok =
    readAccelRaw(
      ax_r,
      ay_r,
      az_r);
  float vibration = 0.0f;
  float vibrationG = 0.0f;
  float tiltScore = 0.0f;
  float xAngle = baselineX;
  float yAngle = baselineY;
  float zAngle = baselineZ;
  float xDeviation = 0.0f;
  float yDeviation = 0.0f;
  float zDeviation = 0.0f;
  float accelMag =
    prevAccelMag;
  if (ok)
  {
    float axg =
      rawToG(ax_r);
    float ayg =
      rawToG(ay_r);
    float azg =
      rawToG(az_r);
    accelMag =
      calculateAccelMagnitude(
        axg,
        ayg,
        azg);
    vibration =
      computeVibration(
        accelMag,
        prevAccelMag,
        vibrationG);
    computeTiltAngles(
      axg,
      ayg,
      azg,
      xAngle,
      yAngle,
      zAngle);
    xDeviation =
      fabs(
        xAngle -
        baselineX);
    yDeviation =
      fabs(
        yAngle -
        baselineY);
    zDeviation =
      fabs(
        zAngle -
        baselineZ);
    tiltScore =
      computeTiltScore(
        xDeviation,
        yDeviation,
        zDeviation);
    prevAccelMag =
      accelMag;
  }
  // Combine the sensor scores using the weights
  float Wsum =
      PIR_WEIGHT * pirVal
    + VIBRATION_WEIGHT * vibration
    + TILT_WEIGHT * tiltScore
    + SIGNAL_LOST_WEIGHT * Earth;
  // Applying alarm confirmation and clearing 
  bool sensorAlarm =
    updateAlarmState(Wsum);
  bool alarm =
    sensorAlarm &&
    !getMaintenanceMode();
  // local buzzer and LEDs control logic
  if (alarm)
  {
    digitalWrite(
      PIN_BUZZER,
      HIGH);
    digitalWrite(
      PIN_LED_RED,
      HIGH);
    digitalWrite(
      PIN_LED_GREEN,
      LOW);
  }
  else
  {
    digitalWrite(
      PIN_BUZZER,
      LOW);
    digitalWrite(
      PIN_LED_RED,
      LOW);
    digitalWrite(
      PIN_LED_GREEN,
      HIGH);
  }
  // Send an SMS when a new alarm starts 
  bool newAlarmTrip = alarm && !alarmWasActive;
  bool alarmCleared = !alarm && alarmWasActive;
  if (newAlarmTrip)
  {
    queueAlarmSMS();
  }
  queueFirebaseAlarm(
    newAlarmTrip,
    alarmCleared,
    Earth == 0.0f,
    pirRaw == HIGH,
    vibrationG,
    max(xDeviation, max(yDeviation, zDeviation)),
    Wsum);
  alarmWasActive = alarm;
  serviceGSM();
  // Upload dashboard data
  if (
    now - lastFirebaseUpload >=
    FIREBASE_UPLOAD_INTERVAL_MS)
  {
    lastFirebaseUpload = now;
    queueDashboardData(
      pirRaw == HIGH,
      Earth == 0.0f,
      alarm,
      vibrationG,
      max(xDeviation, max(yDeviation, zDeviation)),
      Wsum);
  }
}
