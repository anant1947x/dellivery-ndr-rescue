// Aligned columns keep every route available in the original script.
const copy = {
  hello: ["Hi!", "नमस्ते!", "Namaste!", "வணக்கம்!"],
  formal: ["Hello.", "नमस्कार।", "Namaskar.", "வணக்கம்."],
  intro: [
    "This is Dellivery about your {brand} order.",
    "आपके {brand} ऑर्डर के लिए Dellivery से संदेश है।",
    "Aapke {brand} order ke liye Dellivery se message hai.",
    "உங்கள் {brand} ஆர்டர் குறித்து Dellivery இலிருந்து செய்தி.",
  ],
  CUSTOMER_NOT_REACHABLE: [
    "We couldn’t reach you at delivery. Which day and time work for another attempt?",
    "डिलीवरी के समय संपर्क नहीं हुआ। किस दिन और किस समय दोबारा आएँ?",
    "Delivery ke waqt aapse baat nahi hui. Kis din aur kis time dobara aayein?",
    "டெலிவரி நேரத்தில் உங்களைத் தொடர்பு கொள்ள முடியவில்லை. எந்த நாள், எந்த நேரம் மீண்டும் வரலாம்?",
  ],
  FUTURE_DELIVERY_REQUESTED: [
    "You asked for a later delivery. Which day and time suit you?",
    "आपने बाद में डिलीवरी चाही थी। कौन सा दिन और समय ठीक रहेगा?",
    "Aapko baad mein delivery chahiye thi. Kaunsa din aur time theek rahega?",
    "பிறகு வரச் சொன்னீர்கள். எந்த நாள், எந்த நேரம் வசதி?",
  ],
  ADDRESS_ISSUE: [
    "We couldn’t locate your address. Please share your house or flat number and street, a nearby landmark and six-digit PIN.",
    "पता नहीं मिला। मकान नंबर, गली, पास की पहचान और 6 अंकों का पिनकोड भेजें।",
    "Pata nahi mila. House number, street, paas ka landmark aur 6 digit PIN bhejiye.",
    "முகவரியைக் கண்டுபிடிக்க முடியவில்லை. வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடு அனுப்பவும்.",
  ],
  COD_NOT_READY: [
    "Cash wasn’t available. Would you like a secure online payment link or a different delivery time?",
    "नकद नहीं था। ऑनलाइन भुगतान लिंक चाहिए या डिलीवरी का दूसरा समय?",
    "Cash ready nahi tha. Online payment link chahiye ya naya delivery time?",
    "பணம் தயாராக இல்லை. ஆன்லைன் கட்டண இணைப்பு வேண்டுமா அல்லது வேறு நேரத்தில் வரலாமா?",
  ],
  CUSTOMER_REFUSED: [
    "The courier recorded a refusal. Would you like another attempt or should we return it?",
    "कूरियर ने इनकार दर्ज किया। दोबारा भेजें या वापस करें?",
    "Courier ne refusal likha hai. Dobara bhejein ya wapas karein?",
    "ஆர்டரை ஏற்கவில்லை எனப் பதிவாகியுள்ளது. மீண்டும் அனுப்பவா அல்லது திருப்பி அனுப்பவா?",
  ],
  slot: [
    "Choose morning, afternoon or evening.",
    "सुबह, दोपहर या शाम चुनें।",
    "Subah, dopahar ya shaam chuniye.",
    "காலை, மதியம் அல்லது மாலை தேர்வு செய்யவும்.",
  ],
  day: [
    "Which delivery date works?",
    "किस तारीख को भेजें?",
    "Kaunsi date ko bhejein?",
    "எந்தத் தேதியில் வரலாம்?",
  ],
  invalid: [
    "Delivery is available today through the next three days, except Sundays. Please choose",
    "आज से अगले तीन दिन तक डिलीवरी होती है, रविवार छोड़कर। इनमें से चुनें",
    "Aaj se 3 din tak delivery hai, Sunday chhodkar. Chuniye",
    "இன்று முதல் அடுத்த மூன்று நாட்கள் வரை ஞாயிறு தவிர தேர்வு செய்யவும்",
  ],
  pin: [
    "Please send a valid six-digit pincode.",
    "सही 6 अंकों का पिनकोड भेजें।",
    "Sahi 6 digit pincode bhejiye.",
    "சரியான 6 இலக்க பின்கோடு அனுப்பவும்.",
  ],
  unserved: [
    "We don’t serve that PIN. Please share another nearby serviceable address and PIN.",
    "इस पिनकोड पर सेवा नहीं है। दूसरा पता और पिनकोड भेजें।",
    "Is PIN par delivery nahi hai. Doosra address aur PIN bhejiye.",
    "இந்தப் பின்கோடுக்கு சேவை இல்லை. வேறு முகவரி மற்றும் பின்கோடு அனுப்பவும்.",
  ],
  house: [
    "Please share the house or flat number and street.",
    "घर या फ्लैट नंबर और गली भेजें।",
    "House ya flat number aur street bhejiye.",
    "வீட்டு எண் மற்றும் தெருவை அனுப்பவும்.",
  ],
  landmark: [
    "What’s a nearby landmark?",
    "पास की कोई पहचान बताइए।",
    "Paas ka landmark batayein.",
    "அருகில் உள்ள அடையாளம் என்ன?",
  ],
  reattempt: [
    "Re-attempt on {date}, {slot} (IST).",
    "दोबारा डिलीवरी {date}, {slot} (IST)।",
    "Dobara delivery {date}, {slot} (IST).",
    "மறு டெலிவரி {date}, {slot} (IST).",
  ],
  address_update: [
    "Update the address to {address}.",
    "नया पता {address}।",
    "Naya address {address}.",
    "புதிய முகவரி {address}.",
  ],
  prepaid: [
    "Switch COD to prepaid and have Dellivery send a payment link.",
    "नकद की जगह प्रीपेड करें और Dellivery भुगतान लिंक भेजेगा।",
    "COD se prepaid karein aur Dellivery payment link bhejega.",
    "முன்பணமாக மாற்றி Dellivery கட்டண இணைப்பை அனுப்பும்.",
  ],
  rto: [
    "Return this order to the sender. There will be no further delivery attempt.",
    "ऑर्डर वापस भेज दें। डिलीवरी दोबारा नहीं होगी।",
    "Order wapas bhej dein. Dobara delivery nahi hogi.",
    "ஆர்டரை திருப்பி அனுப்பிவிடலாம். மீண்டும் டெலிவரி செய்யப்படாது.",
  ],
  confirm: [
    "Is that correct? Reply Yes to confirm or tell me what to change.",
    "क्या यह सही है? पुष्टि के लिए हाँ लिखें या बदलाव बताएं।",
    "Sahi hai? Confirm karne ke liye haan likhein ya badlav batayein.",
    "இது சரியா? உறுதிப்படுத்த ஆம் அல்லது மாற்றத்தைச் சொல்லவும்.",
  ],
  done_reattempt: [
    "Booked for {date}, {slot} (IST). Thank you!",
    "{date}, {slot} (IST) की डिलीवरी तय हो गई। धन्यवाद!",
    "{date}, {slot} (IST) ke liye delivery book ho gayi. Dhanyavaad!",
    "{date}, {slot} (IST) டெலிவரி பதிவு செய்யப்பட்டது. நன்றி!",
  ],
  done_address_update: [
    "Your delivery address has been updated. Thank you!",
    "आपका पता बदल दिया गया है। धन्यवाद!",
    "Aapka address update ho gaya. Dhanyavaad!",
    "முகவரி மாற்றப்பட்டது. நன்றி!",
  ],
  done_prepaid: [
    "Dellivery has sent the payment link. Payment is pending. Never share an OTP.",
    "Dellivery ने लिंक भेज दिया है। भुगतान बाकी है। OTP किसी को न दें।",
    "Dellivery ne link bhej diya. Payment baaki hai. OTP share na karein.",
    "Dellivery இணைப்பை அனுப்பியுள்ளது. கட்டணம் நிலுவையில் உள்ளது. OTP பகிர வேண்டாம்.",
  ],
  done_rto: [
    "The return is confirmed. Thanks for letting us know.",
    "वापसी दर्ज हो गई। बताने के लिए धन्यवाद।",
    "Return confirm ho gaya. Batane ke liye shukriya.",
    "திருப்பி அனுப்புவது உறுதி செய்யப்பட்டது. நன்றி.",
  ],
  opt_out: [
    "You’ve opted out. We won’t message you again.",
    "संदेश बंद कर दिए गए हैं। अब कोई संदेश नहीं आएगा।",
    "Messages band kar diye hain. Ab koi message nahi aayega.",
    "செய்திகள் நிறுத்தப்பட்டன. இனி அனுப்ப மாட்டோம்.",
  ],
  close: [
    "I’m sorry for the trouble. I’ll close this chat. Our support desk can help if needed.",
    "असुविधा के लिए माफ़ करें। चैट बंद कर रहे हैं। ज़रूरत पर सहायता टीम से संपर्क करें।",
    "Takleef ke liye maafi. Chat band kar rahe hain. Zarurat par support se baat karein.",
    "சிரமத்திற்கு மன்னிக்கவும். அரட்டையை முடிக்கிறேன். உதவிக்கு ஆதரவு குழுவை அணுகவும்.",
  ],
  policy: [
    "I can only help with delivery. Please contact the brand about pricing or refunds. Would you like a re-attempt or a return?",
    "मैं सिर्फ डिलीवरी में मदद कर सकता हूँ। कीमत या रिफंड के लिए ब्रांड से संपर्क करें। दोबारा भेजें या वापस करें?",
    "Main sirf delivery mein madad kar sakta hoon. Price ya refund ke liye brand se baat karein. Dobara bhejein ya wapas karein?",
    "டெலிவரிக்கு மட்டும் உதவ முடியும். விலை அல்லது பணம் திரும்பப் பெற பிராண்டை அணுகவும். மீண்டும் அனுப்பவா அல்லது திருப்பி அனுப்பவா?",
  ],
  redirect: [
    "I can help with this delivery.",
    "मैं इस डिलीवरी में मदद कर सकता हूँ।",
    "Main delivery mein help kar sakta hoon.",
    "இந்த டெலிவரிக்கு உதவ முடியும்.",
  ],
  change: [
    "I haven’t made a change. What would you like instead?",
    "कोई बदलाव नहीं किया है। क्या बदलना है?",
    "Koi change nahi kiya. Kya badalna hai?",
    "மாற்றம் செய்யவில்லை. என்ன மாற்ற வேண்டும்?",
  ],
  human: [
    "I’m passing this to our support desk for review.",
    "सहायता टीम इसे देखेगी।",
    "Support team isse dekhegi.",
    "உதவி குழுவிற்கு அனுப்புகிறேன்.",
  ],
  pending: [
    "I couldn’t verify the update yet. Our desk will check it.",
    "अभी पुष्टि नहीं हो सकी। हमारी टीम जाँच करेगी।",
    "Abhi confirm nahi hua. Team check karegi.",
    "இன்னும் உறுதியாகவில்லை. எங்கள் குழு சரிபார்க்கும்.",
  ],
  reminder: [
    "One reminder about your {brand} delivery. Do you still need help?",
    "आपकी {brand} डिलीवरी का एक रिमाइंडर। क्या मदद चाहिए?",
    "Aapki {brand} delivery ka reminder. Help chahiye?",
    "உங்கள் {brand} டெலிவரி குறித்த நினைவூட்டல். உதவி தேவையா?",
  ],
  morning: ["morning", "सुबह", "subah", "காலை"],
  afternoon: ["afternoon", "दोपहर", "dopahar", "மதியம்"],
  evening: ["evening", "शाम", "shaam", "மாலை"],
};
export function say(c, key, fields = {}) {
  const idx = ["en", "hi", "hinglish", "ta"].indexOf(c.lang);
  const data = {
    brand: c.event.brand,
    date: fields.date,
    slot: copy[fields.slot]?.[idx],
    address: [fields.line1, fields.landmark, fields.city, fields.pincode]
      .filter(Boolean)
      .join(", "),
  };
  return copy[key][idx].replace(/{(\w+)}/g, (_, k) => data[k] ?? "");
}
