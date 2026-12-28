#include "embed_glue.h"
#include <stdio.h>
#include <string.h>
int main(void){
    uint8_t data[128]={0};
    pengu_init_strings(data,sizeof data);
    if (strcmp(PENGU_COMPONENT,"Hello") || pengu_resolve_string(108)!=108) return 1;
    puts(PENGU_ENTRY);
    return 0;
}
