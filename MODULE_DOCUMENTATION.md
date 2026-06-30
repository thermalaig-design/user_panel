# User Panel Module Documentation

## 1. Gallery Module
### Brief Logic
- Gallery module trust-based album system hai.
- `gallery_folders` table me album/folder data aata hai.
- `gallery_photos` table me har photo ka record save hota hai.
- Folder list me cover image aur total photo count show hota hai.
- Upload flow me image compress hoti hai, phir `gallery` bucket me upload hoti hai, aur DB me `public_url` save hota hai.
- Delete par photo ka DB record aur storage file dono remove hote hain.

### Test Cases
- Selected trust par sirf usi trust ke folders dikhne chahiye.
- Folder create karne par list me naya folder show hona chahiye.
- Rename folder karne par folder name update hona chahiye aur menu close hona chahiye.
- Delete folder karne par folder aur uski photos remove honi chahiye.
- 5 se zyada images ek saath upload nahi honi chahiye.
- 100 KB se badi image compress honi chahiye.
- Uploaded image ka `public_url` bucket URL hona chahiye, base64 nahi.
- Photo delete karne par storage file bhi remove honi chahiye.

## 2. Sponsors Module
### Brief Logic
- Sponsors module me public sponsor card aur details view hota hai.
- Sponsor image `sponsors` bucket me upload hoti hai.
- `photo_url` column me public URL save hota hai.
- My / Others filter trust relation ya ownership ke basis par kaam karta hai.
- Status dropdown active/inactive sponsor state control karta hai.
- Remove action selected sponsor ko trust se detach ya update flow ke through handle karta hai.

### Test Cases
- Sponsor create karne par card list me show hona chahiye.
- Image upload par bucket URL `photo_url` me save hona chahiye.
- Active/Inactive status change hone par card status update hona chahiye.
- My and Others filters count ke saath sahi data dikhane chahiye.
- Remove action ke baad selected sponsor ka trust link update ya remove hona chahiye.
- Invalid date par activation block hona chahiye.
- Date range valid na ho to warning popup aana chahiye.
- Menu/selector close hona chahiye after action save.

## 3. Noticeboard Module
### Brief Logic
- Noticeboard multiple attachments support karta hai.
- Attachments `noticeboard` bucket me upload hote hain.
- `attachments` column me public URL array save hota hai.
- Notice dates aur status se current, upcoming, past categories banti hain.

### Test Cases
- Notice create karne par list me show hona chahiye.
- Attachment upload hone par public URL save hona chahiye.
- Multiple attachments ek notice me add hone chahiye.
- Date range ke basis par current/upcoming/past category update honi chahiye.
- Attachment preview image aur file dono ke liye work karna chahiye.
- Delete notice par attachments bhi remove hone chahiye.

## 4. Events Module
### Brief Logic
- Events module notices jaisa workspace view use karta hai.
- Event records me date, time, type, status aur attachments hote hain.
- Attachments public URL based storage me jaate hain.
- Left list me events filter/sort hote hain aur right panel me selected event details dikhte hain.

### Test Cases
- Event select karne par right side details show honi chahiye.
- List item select hone par selected state highlight hona chahiye.
- Invalid date range par warning show hona chahiye.
- Attachment image preview dikhni chahiye.
- Event create/update ke baad list refresh honi chahiye.
- Empty state me “No event found” ya equivalent message aana chahiye.

## 5. Achievements Module
### Brief Logic
- Achievements me attachments array support hai.
- Files Supabase Storage bucket me upload hoti hain.
- Public URL DB me save hota hai.
- Card me achievement details, date aur attachment preview dikhte hain.

### Test Cases
- Achievement create/update hone par card list me show ho.
- Attachment upload hone par bucket URL save ho.
- Image preview visible ho.
- Remove attachment par file/URL update ho.
- Empty state me no data message show ho.

## 6. Facilities Module
### Brief Logic
- Facilities module trust-based facility records manage karta hai.
- Facility details me name, type, status, description aur attachments hoti hain.
- Image attachments bucket/public URL flow follow karte hain.
- Side list me facility cards aur right panel me selected details show hoti hain.

### Test Cases
- Facility create karne par list me add ho.
- Active/paused status filter sahi count de.
- Attachment upload hone par preview show ho.
- Edit details save karne par updated values reflect ho.
- Delete facility par selected record remove ho.

## 7. Donations Module
### Brief Logic
- Donations module me donation records, amount, amount type aur status show hota hai.
- Image/attachment support public URL flow follow karta hai.
- Sorting and status filters donation records ko organize karte hain.

### Test Cases
- Donation create karne par list update ho.
- Amount aur amount type sahi render ho.
- Status active/inactive filter work kare.
- Attachment preview show ho.
- Delete par record remove ho.

## 8. Membership / Member Details Module
### Brief Logic
- Membership page me module cards dikhte hain.
- Member Details module registered member records show karta hai.
- Search, filter aur selected member card layout use hota hai.
- Currently no-data state tab show hoti hai jab records absent hon.

### Test Cases
- Membership page par module cards visible hon.
- Member Details page open karne par no-data state sahi aaye jab records na hon.
- Search bar ka filter sahi work kare.
- Selected member card highlight ho.
- Module card click karne par expected page open ho.

## 9. Quick Actions / Menu / Home Module
### Brief Logic
- Quick Actions me noticeboard, events, gallery, sponsors jaise modules grouped hote hain.
- Module cards par click karke respective workspace open hota hai.
- Disabled module state me card non-interactive ya greyed out hota hai.

### Test Cases
- Module card click par correct route open ho.
- Disabled module par click ke baad action na ho.
- Back button press karne par home page par return ho.
- Selected trust change hone par modules ka data refresh ho.

## 10. Shared UI / Behavior Rules
### Brief Logic
- Saare module pages me selected trust filter common hota hai.
- Caching use hoti hai taaki reloading smooth rahe.
- Permissions ke hisaab se view/add/edit/delete controls show hote hain.
- Uploads ke baad lists refresh hoti hain.

### Test Cases
- Trust change hone par module data refresh ho.
- Permission false hone par relevant button disable ho.
- Upload/delete ke baad cached stale data na dikhe.
- Responsive layout mobile aur desktop dono par sahi dikhni chahiye.

---

## Notes
- Is documentation ko Word/Google Docs me directly paste kiya ja sakta hai.
- Agar chaho to isko `.docx` format ke content structure ke hisaab se aur formal bhi bana sakta hoon.
